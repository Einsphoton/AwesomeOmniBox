import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, FavoriteItem, HistoryItem } from '../../shared/api';
import type { StoredSource } from './types';
import { config, ensureDirs, paths } from './env';

export interface AuroraState {
  version: 1;
  /** One-time cleanup marker for the legacy seed sources. */
  legacyCleanupVersion: number;
  createdAt: string;
  sources: StoredSource[];
  settings: AppSettings;
  history: HistoryItem[];
  favorites: FavoriteItem[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  siteName: '极光影视',
  tagline: '把散落的片源，收进一束光。',
  playback: {
    preferProxy: true,
    autoPlayNext: true,
    rememberProgress: true,
    seekStep: 10,
  },
  imageProxy: true,
  ambientLight: true,
  autoUpdateSources: true,
};

function initialState(): AuroraState {
  return {
    version: 1,
    legacyCleanupVersion: 1,
    createdAt: new Date().toISOString(),
    sources: [],
    settings: structuredClone(DEFAULT_SETTINGS),
    history: [],
    favorites: [],
  };
}

const LEGACY_SOURCE_NAMES = new Set([
  '极光示例片源',
  '豆瓣推荐',
  '4KMP',
  'HDmoli',
  'NO视频',
]);

const RETIRED_BUILTIN_IDS = new Set(['rebang', 'jinpai']);
const RETIRED_BUILTIN_PATHS = new Set(['影视/采集/热播.js', '影视/采集/金牌.js']);

function migrate(raw: unknown): AuroraState {
  const base = initialState();
  if (!raw || typeof raw !== 'object') return base;
  const value = raw as Partial<AuroraState>;
  let sources = Array.isArray(value.sources) ? value.sources : [];
  let history = Array.isArray(value.history) ? value.history : [];
  let favorites = Array.isArray(value.favorites) ? value.favorites : [];

  // Remove the old default seed/import set exactly once.
  if (value.legacyCleanupVersion !== 1) {
    const removed = new Set(
      sources
        .filter((source) => LEGACY_SOURCE_NAMES.has(source.name))
        .map((source) => source.id),
    );
    sources = sources.filter((source) => !removed.has(source.id));
    history = history.filter((item) => !removed.has(item.sourceId));
    favorites = favorites.filter((item) => !removed.has(item.sourceId));
  }
  // Retire bundled and known upstream copies while preserving library records.
  sources = sources.filter((source) => {
    if (source.builtin && RETIRED_BUILTIN_IDS.has(source.id)) return false;
    const knownUpstream = source.repo?.toLowerCase() === 'silent1566/omnibox-spider';
    return !(RETIRED_BUILTIN_PATHS.has(source.repoPath || '') && (source.builtin || knownUpstream));
  });

  return {
    ...base,
    ...value,
    legacyCleanupVersion: 1,
    settings: {
      ...base.settings,
      ...(value.settings || {}),
      playback: {
        ...base.settings.playback,
        ...(value.settings?.playback || {}),
      },
    },
    sources,
    history,
    favorites,
  };
}

class Store {
  private state: AuroraState;
  private readonly file = paths.stateFile;
  private writeTimer: NodeJS.Timeout | null = null;

  constructor() {
    ensureDirs();
    if (fs.existsSync(this.file)) {
      try {
        this.state = migrate(JSON.parse(fs.readFileSync(this.file, 'utf8')));
      } catch (error) {
        const backup = `${this.file}.corrupt-${Date.now()}`;
        fs.copyFileSync(this.file, backup);
        console.error(`[aurora] state file is corrupt, backed up to ${backup}`, error);
        this.state = initialState();
      }
    } else {
      this.state = initialState();
      this.flush();
    }
  }

  get data(): AuroraState {
    return this.state;
  }

  get settings(): AppSettings {
    return this.state.settings;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.state.settings = {
      ...this.state.settings,
      ...patch,
      playback: {
        ...this.state.settings.playback,
        ...(patch.playback || {}),
      },
    };
    this.persist();
    return this.state.settings;
  }

  mutate(fn: (state: AuroraState) => void): void {
    fn(this.state);
    this.persist();
  }

  upsertSource(source: StoredSource): void {
    const index = this.state.sources.findIndex((item) => item.id === source.id);
    if (index >= 0) this.state.sources[index] = source;
    else this.state.sources.push(source);
    this.persist();
  }

  removeSource(id: string): void {
    this.state.sources = this.state.sources.filter((item) => item.id !== id);
    this.state.history = this.state.history.filter((item) => item.sourceId !== id);
    this.state.favorites = this.state.favorites.filter((item) => item.sourceId !== id);
    this.persist();
  }

  pushHistory(item: HistoryItem): void {
    this.state.history = [
      item,
      ...this.state.history.filter((entry) => entry.key !== item.key),
    ].slice(0, 300);
    this.persist();
  }

  clearHistory(): void {
    this.state.history = [];
    this.persist();
  }

  toggleFavorite(item: FavoriteItem): boolean {
    const exists = this.state.favorites.some((entry) => entry.key === item.key);
    if (exists) {
      this.state.favorites = this.state.favorites.filter((entry) => entry.key !== item.key);
    } else {
      this.state.favorites.unshift(item);
    }
    this.persist();
    return !exists;
  }

  persist(): void {
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      this.flush();
    }, 30);
    this.writeTimer.unref?.();
  }

  flush(): void {
    const temp = `${this.file}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(temp, this.file);
  }

  stats() {
    return {
      sources: this.state.sources.length,
      enabledSources: this.state.sources.filter((source) => source.enabled).length,
      path: this.file,
      bytes: fs.existsSync(this.file) ? fs.statSync(this.file).size : 0,
      version: config.version,
    };
  }
}

export const store = new Store();
