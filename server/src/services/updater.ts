import fs from 'node:fs';
import path from 'node:path';
import type { SourceUpdateDetail, UpdateSourcesResult } from '../../../shared/api';
import { config } from '../env';
import { store } from '../store';
import type { StoredSource } from '../types';
import { fetchText } from '../http';
import { parseScriptMeta } from '../spider/meta';
import { compareVersions } from '../spider/version';

let running: Promise<UpdateSourcesResult> | null = null;
let timer: NodeJS.Timeout | null = null;

function mirrorUrl(url: string): string | null {
  if (!config.githubMirror) return null;
  if (!/^https:\/\/raw\.githubusercontent\.com\//i.test(url)) return null;
  const base = config.githubMirror.endsWith('/') ? config.githubMirror : `${config.githubMirror}/`;
  return `${base}${url}`;
}

async function fetchScript(url: string): Promise<string> {
  const candidates = [url];
  const mirror = mirrorUrl(url);
  if (mirror) candidates.push(mirror);
  let lastError: Error | null = null;
  for (const candidate of candidates) {
    try {
      const text = await fetchText(candidate, {
        headers: { 'User-Agent': 'AuroraHub-Updater/1.0', Accept: 'text/plain,*/*' },
        timeoutMs: 30_000,
      });
      if (text.trim().length < 80) throw new Error('脚本内容为空');
      if (text.length > 4 * 1024 * 1024) throw new Error('脚本超过 4MB');
      return text;
    } catch (error) {
      lastError = error as Error;
    }
  }
  throw lastError || new Error('下载失败');
}

async function checkSource(source: StoredSource): Promise<SourceUpdateDetail> {
  const from = source.version || '0.0.0';
  try {
    const text = await fetchScript(source.scriptUrl!);
    const meta = parseScriptMeta(text, source.name);
    const to = meta.version || from;
    const comparison = compareVersions(to, from);
    let contentChanged = false;
    if (source.builtin || comparison === 0) {
      try {
        contentChanged = fs.readFileSync(source.scriptPath, 'utf8') !== text;
      } catch {
        contentChanged = true;
      }
    }
    const shouldUpdate = comparison > 0 || (source.builtin && comparison === 0 && contentChanged);
    source.lastCheckedAt = new Date().toISOString();

    if (!shouldUpdate) {
      return {
        sourceId: source.id,
        name: source.name,
        from,
        to: from,
        status: 'current',
        message: comparison > 0 ? '发现新版本' : '已是最新',
      };
    }

    fs.mkdirSync(path.dirname(source.scriptPath), { recursive: true });
    fs.writeFileSync(source.scriptPath, text, 'utf8');
    source.name = source.name || meta.name;
    source.version = to;
    source.dependencies = meta.dependencies;
    source.push = meta.push;
    source.description = meta.description || source.description;
    source.author = meta.author || source.author;
    source.updatedAt = new Date().toISOString();
    return {
      sourceId: source.id,
      name: source.name,
      from,
      to,
      status: 'updated',
      message: comparison === 0 ? '已同步内置脚本内容' : `已更新 v${from} → v${to}`,
    };
  } catch (error) {
    source.lastCheckedAt = new Date().toISOString();
    return {
      sourceId: source.id,
      name: source.name,
      from,
      to: from,
      status: 'failed',
      message: (error as Error).message,
    };
  }
}

export async function updateAllSources(force = false): Promise<UpdateSourcesResult> {
  if (running) return running;
  running = (async () => {
    const sources = store.data.sources.filter(
      (source) => Boolean(source.scriptUrl) && (force || source.enabled),
    );
    const details: SourceUpdateDetail[] = [];
    const concurrency = 3;
    for (let index = 0; index < sources.length; index += concurrency) {
      const chunk = sources.slice(index, index + concurrency);
      const results = await Promise.all(chunk.map((source) => checkSource(source)));
      details.push(...results);
    }
    store.flush();
    return {
      checked: sources.length,
      updated: details.filter((item) => item.status === 'updated').length,
      failed: details.filter((item) => item.status === 'failed').length,
      details,
    };
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Background refresher: first check after 30s, then every 6 hours. */
export function startSourceAutoUpdater(): void {
  if (timer) return;
  const tick = () => {
    if (!store.settings.autoUpdateSources) return;
    void updateAllSources(false)
      .then((result) => {
        if (result.updated > 0 || result.failed > 0) {
          console.log(
            `[aurora] source update: checked=${result.checked} updated=${result.updated} failed=${result.failed}`,
          );
        }
      })
      .catch((error) => console.warn('[aurora] source update failed:', (error as Error).message));
  };
  const first = setTimeout(tick, 30_000);
  first.unref?.();
  timer = setInterval(tick, 6 * 60 * 60 * 1000);
  timer.unref?.();
}
