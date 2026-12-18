/**
 * Aurora public API contract.
 *
 * This file is shared by the Node server and the web client. The Android
 * clients mirror these structures (see docs/api.md) so that the exact same
 * Hub can serve browsers, phones and TVs.
 */

export type ApiOk<T> = { ok: true; data: T };
export type ApiError = {
  ok: false;
  error: { code: string; message: string; detail?: string };
};
export type ApiResponse<T> = ApiOk<T> | ApiError;

/* ------------------------------------------------------------------ */
/* Spider data model (OmniBox compatible)                              */
/* ------------------------------------------------------------------ */

export interface Category {
  type_id: string;
  type_name: string;
}

export interface FilterOption {
  name: string;
  value: string;
}

export interface FilterDef {
  key: string;
  name: string;
  init?: string;
  value: FilterOption[];
}

export interface VodItem {
  vod_id: string;
  vod_name: string;
  vod_pic?: string;
  type_id?: string;
  type_name?: string;
  vod_remarks?: string;
  vod_year?: string;
  vod_area?: string;
  vod_douban_score?: string;
  vod_douban_id?: string;
  vod_subtitle?: string;
  vod_tag?: string;
  vod_backdrop?: string;
  search?: number;
  /** Injected by Aurora when aggregating. */
  source_id?: string;
  source_name?: string;
}

export interface Episode {
  name: string;
  playId: string;
  size?: number;
  episodeName?: string;
  episodeOverview?: string;
  episodeAirDate?: string;
  episodeStillPath?: string;
  episodeVoteAverage?: number;
  episodeRuntime?: number;
}

export interface PlaySource {
  name: string;
  episodes: Episode[];
}

export interface DetailVod extends VodItem {
  vod_content?: string;
  vod_director?: string;
  vod_actor?: string;
  vod_lang?: string;
  vod_play_sources?: PlaySource[];
}

export interface BannerItem {
  title: string;
  subtitle?: string;
  backgroundImage: string;
  genre?: string;
  actors?: string;
  description?: string;
}

export interface HomePayload {
  class: Category[];
  list: VodItem[];
  filters?: Record<string, FilterDef[]>;
  banner?: BannerItem[];
}

export interface CategoryPayload {
  page: number;
  pagecount: number;
  total: number;
  list: VodItem[];
}

export interface SearchPayload extends CategoryPayload {
  keyword?: string;
}

export interface PlayUrl {
  name: string;
  url: string;
}

export interface PlayPayload {
  urls?: PlayUrl[];
  url?: string;
  flag?: string;
  header?: Record<string, string>;
  headers?: Record<string, string>;
  parse?: number;
  jx?: number;
  danmaku?: Array<{ name: string; url: string }>;
}

/* ------------------------------------------------------------------ */
/* Hub / source management                                            */
/* ------------------------------------------------------------------ */

export type SourceLanguage = 'js' | 'py';

export interface SourceInfo {
  id: string;
  name: string;
  group: string;
  language: SourceLanguage;
  version: string;
  description?: string;
  author?: string;
  repo?: string;
  repoPath?: string;
  scriptUrl?: string;
  /** Participation in aggregated search (@indexs). */
  indexs: boolean;
  /** Push-style source (@push). */
  push: boolean;
  enabled: boolean;
  order: number;
  env: Record<string, string>;
  dependencies: string[];
  builtin?: boolean;
  /** Last probe result. */
  status?: SourceStatus;
  /** Last time the updater checked this script's source URL. */
  lastCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SourceStatus {
  ok: boolean;
  message: string;
  checkedAt: string;
  latencyMs?: number;
  items?: number;
}

export interface CatalogScript {
  path: string;
  name: string;
  group: string;
  version: string;
  description?: string;
  author?: string;
  indexs: boolean;
  push: boolean;
  dependencies: string[];
  size?: number;
}

export interface CatalogResult {
  repo: string;
  branch: string;
  scripts: CatalogScript[];
  cached: boolean;
  warning?: string;
}

export interface ImportResult {
  added: number;
  updated: number;
  skipped: number;
  sources: SourceInfo[];
  errors: string[];
}

export interface HomeSection {
  source: Pick<SourceInfo, 'id' | 'name' | 'group'>;
  data: HomePayload;
  elapsedMs: number;
  error?: string;
}

export interface DoubanRating {
  score: string;
  doubanId: string;
}

export interface AggregatedHome {
  sections: HomeSection[];
  featured: VodItem[];
  generatedAt: string;
  pending?: boolean;
}

export interface SearchSourceResult {
  sourceId: string;
  sourceName: string;
  list: VodItem[];
  total: number;
  page: number;
  elapsedMs: number;
  error?: string;
}

export interface SearchAggregate {
  query: string;
  results: SearchSourceResult[];
  total: number;
  elapsedMs: number;
}

export interface PlayResponse {
  sourceId: string;
  play: PlayPayload;
  elapsedMs: number;
}

export interface HistoryItem {
  key: string;
  sourceId: string;
  sourceName: string;
  vodId: string;
  vodName: string;
  vodPic?: string;
  episodeName: string;
  playId: string;
  sourceIndex: number;
  episodeIndex: number;
  position: number;
  duration: number;
  updatedAt: string;
}

export interface FavoriteItem {
  key: string;
  sourceId: string;
  sourceName: string;
  vod: VodItem;
  createdAt: string;
}

export interface PlaybackPrefs {
  preferProxy: boolean;
  autoPlayNext: boolean;
  rememberProgress: boolean;
  seekStep: number;
}

export interface AppSettings {
  siteName: string;
  tagline: string;
  playback: PlaybackPrefs;
  imageProxy: boolean;
  /** Periodically fetch newer spider scripts from their source URLs. */
  autoUpdateSources: boolean;
  /** Optional override used when generating absolute URLs (reverse proxy). */
  publicBaseUrl?: string;
  /** Backdrop blur on detail pages. */
  ambientLight: boolean;
}

export interface PublicSettings {
  siteName: string;
  tagline: string;
  playback: PlaybackPrefs;
  imageProxy: boolean;
  ambientLight: boolean;
  autoUpdateSources: boolean;
}

export interface HealthInfo {
  name: string;
  version: string;
  engine: 'process' | 'inline';
  local: boolean;
  sources: number;
  enabledSources: number;
  uptimeSec: number;
  platform: string;
  time: string;
}

export interface EnvTemplateField {
  key: string;
  label: string;
  hint?: string;
  required?: boolean;
  example?: string;
}

export interface SourceUpdateDetail {
  sourceId: string;
  name: string;
  from: string;
  to: string;
  status: 'updated' | 'current' | 'failed';
  message?: string;
}

export interface CastTarget {
  id: string;
  name: string;
  ip: string;
  port: number;
  platform: string;
  protocol?: 'aurora' | 'dlna';
  lastSeen: string;
  online: boolean;
}

export interface CastPlayPayload {
  url: string;
  headers?: Record<string, string>;
  title: string;
  episode?: string;
  poster?: string;
  position?: number;
  hls?: boolean;
}

export interface CastSendResult {
  target: string;
  delivered: boolean;
}

export interface UpdateSourcesResult {
  checked: number;
  updated: number;
  failed: number;
  details: SourceUpdateDetail[];
}

export interface ProbeResult {
  ok: boolean;
  message: string;
  elapsedMs: number;
  categories?: number;
  items?: number;
  logs?: string[];
}

export interface HistoryPayload {
  items: HistoryItem[];
}

export interface FavoritesPayload {
  items: FavoriteItem[];
}
