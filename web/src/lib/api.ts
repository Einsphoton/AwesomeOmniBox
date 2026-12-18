import type {
  AggregatedHome,
  AppSettings,
  CategoryPayload,
  DetailVod,
  DoubanRating,
  FavoriteItem,
  HealthInfo,
  HistoryItem,
  PlayResponse,
  PublicSettings,
  SearchAggregate,
  SourceInfo,
  CatalogResult,
  ImportResult,
  ProbeResult,
  UpdateSourcesResult,
  CastTarget,
  CastSendResult,
} from '../../../shared/api';

const BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || '';

export class ApiFailure extends Error {
  code: string;
  status: number;

  constructor(message: string, code = 'request_failed', status = 0) {
    super(message);
    this.name = 'ApiFailure';
    this.code = code;
    this.status = status;
  }
}

const catalogCache = new Map<string, { task: Promise<unknown>; expiresAt: number }>();

function catalogRequest<T>(path: string, refresh = false, keep: (value: T) => boolean = () => true): Promise<T> {
  const cached = catalogCache.get(path);
  if (!refresh && cached && cached.expiresAt > Date.now()) return cached.task as Promise<T>;

  const task = request<T>(refresh ? `${path}&refresh=1` : path);
  const entry = { task, expiresAt: Infinity };
  if (catalogCache.size >= 64) catalogCache.delete(catalogCache.keys().next().value!);
  catalogCache.set(path, entry);
  function settle(value?: T) {
    if (catalogCache.get(path) !== entry) return;
    if (value !== undefined && keep(value)) entry.expiresAt = Date.now() + 5 * 60_000;
    else catalogCache.delete(path);
  }
  void task.then(settle, () => settle());
  return task;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
  } catch (error) {
    throw new ApiFailure('无法连接 Aurora Hub，请检查服务是否在线', 'network_error');
  }
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    throw new ApiFailure(`服务返回了非 JSON 响应（HTTP ${response.status}）`, 'bad_response', response.status);
  }
  if (!response.ok || !payload?.ok) {
    throw new ApiFailure(
      payload?.error?.message || `请求失败（HTTP ${response.status}）`,
      payload?.error?.code || 'request_failed',
      response.status,
    );
  }
  if (init.method && path.startsWith('/api/sources') && !path.endsWith('/probe')) {
    catalogCache.clear();
  }
  return payload.data as T;
}

export const api = {
  health: () => request<HealthInfo>('/api/health'),
  settings: () => request<PublicSettings>('/api/settings'),
  patchSettings: (patch: Partial<AppSettings>) =>
    request<PublicSettings>('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) }),
  stats: () => request<any>('/api/stats'),
  sources: () => request<SourceInfo[]>('/api/sources'),
  patchSource: (id: string, patch: Record<string, unknown>) =>
    request<SourceInfo>(`/api/sources/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteSource: (id: string) =>
    request<{ deleted: boolean }>(`/api/sources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  probeSource: (id: string) =>
    request<ProbeResult>(`/api/sources/${encodeURIComponent(id)}/probe`, { method: 'POST' }),
  refreshSource: (id: string) =>
    request<SourceInfo>(`/api/sources/${encodeURIComponent(id)}/refresh`, { method: 'POST' }),
  updateSources: (force = false) =>
    request<UpdateSourcesResult>('/api/sources/update', { method: 'POST', body: JSON.stringify({ force }) }),
  castTargets: () => request<CastTarget[]>('/api/cast/targets?refresh=1'),
  castSend: (payload: { targetId: string; url: string; headers?: Record<string, string>; title: string; episode?: string; poster?: string; position?: number; hls?: boolean }) =>
    request<CastSendResult>('/api/cast/send', { method: 'POST', body: JSON.stringify(payload) }),
  reorderSources: (ids: string[]) =>
    request<SourceInfo[]>('/api/sources/reorder', { method: 'POST', body: JSON.stringify({ ids }) }),
  scanRepo: (repo: string, force = false) =>
    request<CatalogResult>('/api/catalog/scan', {
      method: 'POST',
      body: JSON.stringify({ repo, force }),
    }),
  importRepo: (repo: string, paths: string[]) =>
    request<ImportResult>('/api/sources/import', {
      method: 'POST',
      body: JSON.stringify({ repo, paths }),
    }),
  importUrl: (url: string, name?: string, group?: string) =>
    request<ImportResult>('/api/sources/import', {
      method: 'POST',
      body: JSON.stringify({ url, name, group }),
    }),
  home: (source?: string, refresh = false) => {
    if (source) {
      return catalogRequest<AggregatedHome>(
        `/api/home?source=${encodeURIComponent(source)}`, refresh,
        (home) => !!home.sections[0] && !home.sections[0].error,
      );
    }
    return request<AggregatedHome>(`/api/home?progressive=1${refresh ? '&refresh=1' : ''}`);
  },
  category: (source: string, categoryId: string, page: number, filters: Record<string, string>) => {
    const params = new URLSearchParams({
      source,
      categoryId,
      page: String(page),
    });
    if (Object.keys(filters).length > 0) params.set('filters', JSON.stringify(filters));
    return catalogRequest<CategoryPayload>(`/api/category?${params.toString()}`);
  },
  detail: (source: string, id: string) =>
    catalogRequest<DetailVod>(`/api/detail?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`),
  rating: (source: string, id: string) =>
    request<{ rating: DoubanRating | null }>(`/api/rating?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`),
  search: (keyword: string) =>
    request<SearchAggregate>(`/api/search?q=${encodeURIComponent(keyword)}`),
  play: (source: string, playId: string, flag?: string) =>
    request<PlayResponse>('/api/play', {
      method: 'POST',
      body: JSON.stringify({ source, playId, flag }),
    }),
  history: () => request<{ items: HistoryItem[] }>('/api/history'),
  saveHistory: (item: Partial<HistoryItem> & { vod: any; sourceId: string }) =>
    request<HistoryItem>('/api/history', { method: 'POST', body: JSON.stringify(item) }),
  clearHistory: () => request<{ cleared: boolean }>('/api/history', { method: 'DELETE' }),
  favorites: () => request<{ items: FavoriteItem[] }>('/api/favorites'),
  toggleFavorite: (sourceId: string, vod: any, sourceName?: string) =>
    request<{ favorited: boolean }>('/api/favorites', {
      method: 'POST',
      body: JSON.stringify({ sourceId, vod, sourceName }),
    }),
};

export function assetUrl(path?: string): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path) || path.startsWith('data:')) return path;
  return `${BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export function imageUrl(url: string | undefined, proxy: boolean, referer = ''): string {
  if (!url) return '';
  if (url.startsWith('/')) return assetUrl(url);
  if (!/^https?:\/\//i.test(url)) return url;
  if (!proxy) return url;
  const params = new URLSearchParams({ url });
  if (referer) params.set('referer', referer);
  return `${BASE}/api/image?${params.toString()}`;
}

export function encodePlayHeaders(headers: Record<string, string> | undefined): string {
  if (!headers || Object.keys(headers).length === 0) return '';
  const json = JSON.stringify(headers);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function proxyMediaUrl(url: string, headers?: Record<string, string>): string {
  const params = new URLSearchParams({ url });
  const encoded = encodePlayHeaders(headers);
  if (encoded) params.set('h', encoded);
  return `${BASE}/api/proxy?${params.toString()}`;
}
