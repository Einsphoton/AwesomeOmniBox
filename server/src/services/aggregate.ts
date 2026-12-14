import type {
  AggregatedHome,
  CategoryPayload,
  DetailVod,
  HomePayload,
  HomeSection,
  PlayPayload,
  PlayResponse,
  SearchAggregate,
  SearchPayload,
  SearchSourceResult,
  VodItem,
} from '../../../shared/api';
import { load } from 'cheerio';
import { matchesFacets, missingCategoryFilters } from '../../../shared/facets';
import { config } from '../env';
import { store } from '../store';
import type { StoredSource } from '../types';
import { runSpider } from '../spider/runner';
import { requireSource } from './sources';

interface CacheEntry<T> {
  at: number;
  data: T;
}

const homeCache = new Map<string, CacheEntry<HomePayload>>();
const detailCache = new Map<string, CacheEntry<DetailVod | null>>();

export function clearAggregateCache(sourceId?: string): void {
  if (!sourceId) {
    homeCache.clear();
    detailCache.clear();
    return;
  }
  for (const key of homeCache.keys()) if (key.startsWith(`${sourceId}:`)) homeCache.delete(key);
  for (const key of detailCache.keys()) if (key.startsWith(`${sourceId}:`)) detailCache.delete(key);
}

function decodeEntities(value: unknown): string {
  return String(value ?? '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ');
}

function summaryText(value: unknown): string {
  const text = String(value ?? '');
  if (!/<[a-z][^>]*>/i.test(text)) return decodeEntities(text).trim();
  const document = load(text.replace(/<br\s*\/?\s*>|<\/(p|div)>/gi, '$&\n'), null, false);
  document('script,style').remove();
  return document.root().text().trim();
}

function normalizeVod(raw: any, source: StoredSource): VodItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.vod_id ?? raw.id ?? raw.videoId ?? raw.video_id;
  const name = raw.vod_name ?? raw.name ?? raw.title;
  if (!id || !name) return null;
  return {
    ...raw,
    vod_id: String(id),
    vod_name: decodeEntities(name),
    vod_pic: raw.vod_pic || raw.pic || raw.cover || raw.poster || '',
    type_id: raw.type_id !== undefined ? String(raw.type_id) : '',
    type_name: decodeEntities(raw.type_name || raw.typeName || ''),
    vod_remarks: decodeEntities(raw.vod_remarks || raw.remarks || ''),
    vod_year: decodeEntities(raw.vod_year || raw.year || raw.releaseYear || ''),
    vod_area: decodeEntities(raw.vod_area || raw.area || raw.region || raw.country || ''),
    vod_douban_score: raw.vod_douban_score || raw.score || '',
    source_id: source.id,
    source_name: source.name,
  };
}

function normalizeHome(raw: any, source: StoredSource): HomePayload {
  const payload = raw && typeof raw === 'object' ? raw : {};
  const classList = Array.isArray(payload.class)
    ? payload.class
        .map((item: any) => ({
          type_id: String(item?.type_id ?? item?.id ?? ''),
          type_name: decodeEntities(item?.type_name ?? item?.name ?? ''),
        }))
        .filter((item: { type_id: string; type_name: string }) => item.type_id && item.type_name)
    : Array.isArray(payload.categories)
      ? payload.categories
          .map((item: any) => ({
            type_id: String(item?.type_id ?? item?.id ?? ''),
            type_name: decodeEntities(item?.type_name ?? item?.name ?? ''),
          }))
          .filter((item: { type_id: string; type_name: string }) => item.type_id && item.type_name)
      : [];
  const list = (Array.isArray(payload.list) ? payload.list : [])
    .map((item: any) => normalizeVod(item, source))
    .filter(Boolean) as VodItem[];
  const banner = Array.isArray(payload.banner) ? payload.banner : undefined;
  if (banner) {
    const backdrops = new Map<string, string>();
    for (const item of banner) {
      if (item?.title && item?.backgroundImage) backdrops.set(String(item.title), String(item.backgroundImage));
    }
    for (const item of list) {
      const backdrop = backdrops.get(item.vod_name);
      if (backdrop) item.vod_backdrop = backdrop;
    }
  }
  const rawFilters = payload.filters && typeof payload.filters === 'object' ? payload.filters : {};
  const filters = Object.fromEntries(classList.map(({ type_id }: { type_id: string }) => {
    const native = Array.isArray(rawFilters[type_id]) ? rawFilters[type_id] : [];
    return [type_id, [...native, ...missingCategoryFilters(native, list)]];
  }));
  return {
    class: classList,
    list,
    filters,
    banner,
  };
}

export async function sourceHome(source: StoredSource, force = false): Promise<{ data: HomePayload; elapsedMs: number; error?: string }> {
  const key = `${source.id}:home`;
  const cached = homeCache.get(key);
  if (!force && cached && Date.now() - cached.at < config.homeCacheTtlMs) {
    return { data: cached.data, elapsedMs: 0 };
  }
  const outcome = await runSpider<any>(source, 'home', {}, { from: 'web', sourceId: source.id }, 18_000);
  if (!outcome.ok) {
    return {
      data: { class: [], list: [] },
      elapsedMs: outcome.elapsedMs,
      error: outcome.error?.message || '获取首页失败',
    };
  }
  const data = normalizeHome(outcome.data, source);
  homeCache.set(key, { at: Date.now(), data });
  return { data, elapsedMs: outcome.elapsedMs };
}

export async function aggregatedHome(force = false): Promise<AggregatedHome> {
  const sources = store.data.sources
    .filter((source) => source.enabled && !source.push)
    .sort((a, b) => a.order - b.order)
    .slice(0, 8);

  const results = await Promise.all(
    sources.map(async (source) => {
      const home = await sourceHome(source, force);
      return { source, home };
    }),
  );

  const sections: HomeSection[] = [];
  for (const { source, home } of results) {
    if (home.data.list.length === 0 && !home.error) continue;
    if (home.data.list.length === 0 && home.error) {
      sections.push({
        source: { id: source.id, name: source.name, group: source.group },
        data: home.data,
        elapsedMs: home.elapsedMs,
        error: home.error,
      });
      continue;
    }
    sections.push({
      source: { id: source.id, name: source.name, group: source.group },
      data: { ...home.data, list: home.data.list.slice(0, 40) },
      elapsedMs: home.elapsedMs,
    });
  }

  const featured: VodItem[] = [];
  const seen = new Set<string>();
  const pools = sections.filter((section) => !section.error).map((section) => section.data.list);
  const max = Math.max(0, ...pools.map((pool) => pool.length));
  for (let index = 0; index < max && featured.length < 8; index += 1) {
    for (const pool of pools) {
      const item = pool[index];
      if (!item || !item.vod_pic) continue;
      const key = `${item.vod_name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      featured.push(item);
      if (featured.length >= 8) break;
    }
  }

  return {
    sections,
    featured,
    generatedAt: new Date().toISOString(),
  };
}

export async function categoryList(
  sourceId: string,
  categoryId: string,
  page: number,
  filters: Record<string, string> = {},
): Promise<CategoryPayload> {
  const source = requireSource(sourceId);
  const { _year = '', _area = '', ...nativeFilters } = filters || {};
  const outcome = await runSpider<any>(
    source,
    'category',
    { categoryId, type_id: categoryId, page, filters: nativeFilters, extend: nativeFilters },
    { from: 'web', sourceId },
    20_000,
  );
  if (!outcome.ok) {
    const error = new Error(outcome.error?.message || '获取分类失败');
    (error as any).status = 502;
    (error as any).code = 'category_failed';
    throw error;
  }
  const payload = outcome.data || {};
  return {
    page: Number(payload.page) || page,
    pagecount: Number(payload.pagecount) || 0,
    total: Number(payload.total) || 0,
    list: ((Array.isArray(payload.list) ? payload.list : [])
      .map((item: any) => normalizeVod(item, source))
      .filter(Boolean) as VodItem[]).filter((vod) => matchesFacets(vod, _year, _area)),
  };
}

export async function detail(sourceId: string, videoId: string): Promise<DetailVod> {
  const source = requireSource(sourceId);
  const key = `${sourceId}:${videoId}`;
  const cached = detailCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60_000) {
    if (!cached.data) throw new Error('详情为空');
    return cached.data;
  }
  const outcome = await runSpider<any>(source, 'detail', { videoId, vod_id: videoId, id: videoId }, { from: 'web', sourceId }, 22_000);
  if (!outcome.ok) {
    const error = new Error(outcome.error?.message || '获取详情失败');
    (error as any).status = 502;
    (error as any).code = 'detail_failed';
    throw error;
  }
  const raw = Array.isArray(outcome.data?.list) ? outcome.data.list[0] : outcome.data;
  const normalized = normalizeVod(raw, source) as DetailVod | null;
  if (!normalized) {
    throw new Error('详情为空');
  }
  const playSources = Array.isArray(raw?.vod_play_sources)
    ? raw.vod_play_sources
        .map((line: any) => ({
          name: String(line?.name || '线路'),
          episodes: (Array.isArray(line?.episodes) ? line.episodes : [])
            .map((episode: any) => ({
              ...episode,
              name: String(episode?.name || episode?.episodeName || '正片'),
              playId: String(episode?.playId ?? episode?.id ?? episode?.url ?? ''),
            }))
            .filter((episode: any) => episode.playId),
        }))
        .filter((line: any) => line.episodes.length > 0)
    : [];
  const playableScore = (line: any): number => {
    const probe = `${line.name || ''} ${line.episodes?.[0]?.name || ''}`.toLowerCase();
    let score = 0;
    if (/m3u8|mp4|直链|direct|高清|1080|4k/.test(probe)) score += 10;
    if (/share|解析|parse|网盘|云播/.test(probe)) score -= 8;
    return score;
  };
  playSources.sort((a: any, b: any) => playableScore(b) - playableScore(a));

  const data: DetailVod = {
    ...normalized,
    vod_content: summaryText(raw?.vod_content || raw?.content || raw?.description),
    vod_director: raw?.vod_director || raw?.director || '',
    vod_actor: raw?.vod_actor || raw?.actors || '',
    vod_area: raw?.vod_area || raw?.area || '',
    vod_play_sources: playSources,
  };
  detailCache.set(key, { at: Date.now(), data });
  return data;
}

function normalizePlay(raw: any): PlayPayload {
  const payload = raw && typeof raw === 'object' ? raw : {};
  let urls: Array<{ name: string; url: string }> = [];
  if (Array.isArray(payload.urls)) {
    urls = payload.urls
      .map((item: any) => ({
        name: String(item?.name || '线路'),
        url: String(item?.url || item?.playUrl || ''),
      }))
      .filter((item: { url: string }) => /^https?:\/\//i.test(item.url));
  }
  if (urls.length === 0) {
    if (typeof payload.url === 'string') {
      urls = [{ name: payload.flag ? String(payload.flag) : '默认', url: payload.url }];
    } else if (Array.isArray(payload.url)) {
      urls = payload.url
        .map((url: any, index: number) => ({
          name: `线路 ${index + 1}`,
          url: String(url),
        }))
        .filter((item: { url: string }) => /^https?:\/\//i.test(item.url));
    } else if (payload.url && typeof payload.url === 'object' && Array.isArray(payload.url.values)) {
      urls = payload.url.values.map((url: string, index: number) => ({
        name: `线路 ${index + 1}`,
        url: String(url),
      }));
    }
  }
  const headers = payload.header || payload.headers || {};
  return {
    ...payload,
    urls,
    url: urls[0]?.url || (typeof payload.url === 'string' ? payload.url : ''),
    header: headers,
    headers,
    parse: Number(payload.parse) || 0,
  };
}

export async function play(sourceId: string, playId: string, flag?: string): Promise<PlayResponse> {
  const source = requireSource(sourceId);
  const outcome = await runSpider<any>(
    source,
    'play',
    { playId, play_id: playId, id: playId, flag: flag || '' },
    { from: 'web', sourceId },
    30_000,
  );
  if (!outcome.ok) {
    const error = new Error(outcome.error?.message || '获取播放地址失败');
    (error as any).status = 502;
    (error as any).code = 'play_failed';
    throw error;
  }
  return {
    sourceId,
    play: normalizePlay(outcome.data),
    elapsedMs: outcome.elapsedMs,
  };
}

export async function searchAll(keyword: string): Promise<SearchAggregate> {
  const started = Date.now();
  const sources = store.data.sources
    .filter((source) => source.enabled && source.indexs)
    .sort((a, b) => a.order - b.order)
    .slice(0, 24);

  const results: SearchSourceResult[] = await Promise.all(
    sources.map(async (source) => {
      const localStart = Date.now();
      const outcome = await runSpider<any>(
        source,
        'search',
        { keyword, key: keyword, wd: keyword, page: 1, quick: 0 },
        { from: 'web', sourceId: source.id },
        20_000,
      );
      if (!outcome.ok) {
        return {
          sourceId: source.id,
          sourceName: source.name,
          list: [],
          total: 0,
          page: 1,
          elapsedMs: Date.now() - localStart,
          error: outcome.error?.message || '搜索失败',
        };
      }
      const payload: SearchPayload = outcome.data || {};
      const items = (Array.isArray(payload.list) ? payload.list : [])
        .map((item: any) => normalizeVod(item, source))
        .filter(Boolean) as VodItem[];
      const list = [...new Map(items.map((item) => [item.vod_id, item])).values()];
      return {
        sourceId: source.id,
        sourceName: source.name,
        list,
        total: Number(payload.total) || list.length,
        page: Number(payload.page) || 1,
        elapsedMs: Date.now() - localStart,
      };
    }),
  );

  const total = results.reduce((sum, item) => sum + item.list.length, 0);
  return {
    query: keyword,
    results: results.sort((a, b) => b.list.length - a.list.length || a.sourceName.localeCompare(b.sourceName, 'zh')),
    total,
    elapsedMs: Date.now() - started,
  };
}

export async function searchOne(sourceId: string, keyword: string, page = 1): Promise<SearchPayload> {
  const source = requireSource(sourceId);
  const outcome = await runSpider<any>(
    source,
    'search',
    { keyword, key: keyword, wd: keyword, page, quick: 0 },
    { from: 'web', sourceId },
    20_000,
  );
  if (!outcome.ok) {
    const error = new Error(outcome.error?.message || '搜索失败');
    (error as any).status = 502;
    (error as any).code = 'search_failed';
    throw error;
  }
  const payload = outcome.data || {};
  return {
    page: Number(payload.page) || page,
    pagecount: Number(payload.pagecount) || 0,
    total: Number(payload.total) || 0,
    list: (Array.isArray(payload.list) ? payload.list : [])
      .map((item: any) => normalizeVod(item, source))
      .filter(Boolean) as VodItem[],
  };
}
