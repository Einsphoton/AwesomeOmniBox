import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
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
import { config, paths } from '../env';
import { validRating } from '../../../shared/rating';
import { withCachedRating } from './ratings';
import { store } from '../store';
import type { StoredSource } from '../types';
import { runSpider } from '../spider/runner';
import { requireSource } from './sources';

interface CacheEntry<T> {
  at: number;
  data: T;
}

interface HomeResult {
  data: HomePayload;
  elapsedMs: number;
  error?: string;
}

interface HomeCache {
  revision: string;
  file: string;
  cached?: CacheEntry<HomePayload>;
  failed?: CacheEntry<HomeResult>;
  pending?: Promise<HomeResult>;
}

const homeCache = new Map<string, HomeCache>();
const detailCache = new Map<string, CacheEntry<DetailVod>>();
const HOME_RETRY_MS = 45_000;
const HOME_STALE_MS = 7 * 24 * 60 * 60_000;

function sourceHomeCache(source: StoredSource): HomeCache {
  const revision = createHash('sha256').update(JSON.stringify([
    source.name, source.version, source.updatedAt, source.env,
  ])).digest('hex');
  const current = homeCache.get(source.id);
  if (current?.revision === revision) return current;
  const id = createHash('sha256').update(source.id).digest('hex');
  const file = path.join(paths.cacheDir, `home-${id}.json`);
  const cache: HomeCache = { revision, file };
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved.revision === revision && Array.isArray(saved.cached?.data?.list)) cache.cached = saved.cached;
  } catch {
    // A missing or damaged cache can be rebuilt from the source.
  }
  homeCache.set(source.id, cache);
  return cache;
}

function cachedHome(cache: HomeCache): HomeResult | undefined {
  if (cache.cached && Date.now() - cache.cached.at < HOME_STALE_MS) {
    return { data: cache.cached.data, elapsedMs: 0 };
  }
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
    vod_douban_score: validRating(raw.vod_douban_score) || validRating(raw.score) || '',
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
    if (source.repoPath === '影视/采集/毒舌03.js' && type_id === '1') {
      const year = native.find((item) => item.key === 'year');
      if (year && Array.isArray(year.value)) {
        const existing = new Set(year.value.map((option: any) => String(option.value)));
        const classicYears = Array.from({ length: 20 }, (_, index) => String(1999 - index))
          .filter((value) => !existing.has(value))
          .map((value) => ({ name: value, value }));
        year.value = [...year.value, ...classicYears];
      }
    }
    return [type_id, [...native, ...missingCategoryFilters(native, list)]];
  }));
  return {
    class: classList,
    list,
    filters,
    banner,
  };
}

function refreshSourceHome(source: StoredSource, cache: HomeCache, force: boolean): Promise<HomeResult> | undefined {
  if (cache.pending) return cache.pending;
  if (!force && (
    (cache.cached && Date.now() - cache.cached.at < config.homeCacheTtlMs) ||
    (cache.failed && Date.now() - cache.failed.at < HOME_RETRY_MS)
  )) return;

  cache.pending = (async () => {
    const outcome = await runSpider<any>(source, 'home', {}, { from: 'web', sourceId: source.id }, 18_000)
      .catch((error: Error) => ({ ok: false, error, data: null, elapsedMs: 0 }));
    const data = normalizeHome(outcome.data, source);
    if (!outcome.ok || data.list.length === 0) {
      const result = {
        data,
        elapsedMs: outcome.elapsedMs,
        error: !outcome.ok ? outcome.error?.message || '获取首页失败' : undefined,
      };
      cache.failed = { at: Date.now(), data: result };
      return cachedHome(cache) || result;
    }
    cache.failed = undefined;
    cache.cached = { at: Date.now(), data };
    if (homeCache.get(source.id) === cache) {
      try {
        fs.writeFileSync(`${cache.file}.tmp`, JSON.stringify({ revision: cache.revision, cached: cache.cached }));
        fs.renameSync(`${cache.file}.tmp`, cache.file);
      } catch {
        // In-memory caching also works when the data volume is unwritable.
      }
    }
    return { data, elapsedMs: outcome.elapsedMs };
  })().finally(() => { cache.pending = undefined; });
  return cache.pending;
}

function ratedHome(home: HomeResult): HomeResult {
  return { ...home, data: { ...home.data, list: home.data.list.map(withCachedRating) } };
}

export async function sourceHome(source: StoredSource, force = false): Promise<HomeResult> {
  const cache = sourceHomeCache(source);
  const pending = refreshSourceHome(source, cache, force);
  const result = (!force && cachedHome(cache)) || await pending || cachedHome(cache) || cache.failed?.data;
  return ratedHome(result || { data: { class: [], list: [] }, elapsedMs: 0 });
}

export async function aggregatedHome(force = false, progressive = false): Promise<AggregatedHome> {
  const sources = store.data.sources
    .filter((source) => source.enabled && !source.push)
    .sort((a, b) => a.order - b.order)
    .slice(0, 8);

  let pending = false;
  let results: Array<{ source: StoredSource; home: HomeResult }>;
  if (progressive) {
    const entries = sources.map((source) => {
      const cache = sourceHomeCache(source);
      refreshSourceHome(source, cache, force);
      return { source, cache };
    });
    results = entries.flatMap(({ source, cache }) => {
      const home = cachedHome(cache) || cache.failed?.data;
      pending ||= Boolean(cache.pending);
      return home ? [{ source, home: ratedHome(home) }] : [];
    });
  } else {
    results = await Promise.all(sources.map(async (source) => ({ source, home: await sourceHome(source, force) })));
  }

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
    ...(pending ? { pending } : {}),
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
      .filter(Boolean) as VodItem[]).filter((vod) => matchesFacets(vod, _year, _area)).map(withCachedRating),
  };
}

export async function detail(sourceId: string, videoId: string): Promise<DetailVod> {
  const source = requireSource(sourceId);
  const key = JSON.stringify([sourceId, source.updatedAt, videoId]);
  const cached = detailCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60_000) {
    return withCachedRating(cached.data);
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
  if (detailCache.size >= 300) detailCache.delete(detailCache.keys().next().value!);
  detailCache.set(key, { at: Date.now(), data });
  return withCachedRating(data);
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
      const list = [...new Map(items.map((item) => [item.vod_id, item])).values()].map(withCachedRating);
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
      .filter(Boolean).map(withCachedRating) as VodItem[],
  };
}
