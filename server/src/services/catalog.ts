import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { unzipSync } from 'fflate';
import type { CatalogResult, CatalogScript } from '../../../shared/api';
import { config, paths } from '../env';
import { fetchBuffer, fetchJson, fetchText } from '../http';
import { catalogEntry, isSpiderScript, parseScriptMeta } from '../spider/meta';

export interface RepoRef {
  owner: string;
  repo: string;
  branch: string;
}

export interface RepoFile {
  path: string;
  text: string;
  size: number;
}

export interface RepoSnapshot {
  repo: string;
  branch: string;
  files: RepoFile[];
  scripts: CatalogScript[];
  warning?: string;
  fetchedAt: number;
}

const memoryCache = new Map<string, RepoSnapshot>();
const CACHE_TTL = 10 * 60_000;

export function parseRepoInput(input: string): RepoRef {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('请输入 GitHub 仓库地址');
  const cleaned = raw
    .replace(/^https?:\/\/(?:gh-proxy\.com\/)?/i, '')
    .replace(/^github\.com\//i, '')
    .replace(/^www\.github\.com\//i, '')
    .replace(/\.git$/i, '');
  const tree = /^([^/]+)\/([^/?#]+)(?:\/tree\/([^/?#]+))?/i.exec(cleaned);
  if (!tree) throw new Error('无法识别的仓库地址，请使用 owner/repo 或 GitHub URL');
  return {
    owner: tree[1],
    repo: tree[2],
    branch: tree[3] || 'main',
  };
}

function archiveUrls(ref: RepoRef): string[] {
  return [
    `https://codeload.github.com/${ref.owner}/${ref.repo}/zip/refs/heads/${ref.branch}`,
    `https://github.com/${ref.owner}/${ref.repo}/archive/refs/heads/${ref.branch}.zip`,
  ];
}

function repoKey(ref: RepoRef): string {
  return `repo-${ref.owner}-${ref.repo}-${ref.branch}`.replace(/[^\w.-]/g, '_');
}

async function downloadArchive(ref: RepoRef): Promise<Buffer> {
  const cacheFile = path.join(paths.cacheDir, `${repoKey(ref)}.zip`);
  if (fs.existsSync(cacheFile)) {
    const stat = fs.statSync(cacheFile);
    if (Date.now() - stat.mtimeMs < 15 * 60_000 && stat.size > 1024) {
      return fs.readFileSync(cacheFile);
    }
  }
  let lastError: Error | null = null;
  for (const url of archiveUrls(ref)) {
    try {
      const buffer = await fetchBuffer(url, { timeoutMs: 90_000 });
      if (buffer.length < 1024) throw new Error('仓库压缩包为空');
      if (buffer.length > 120 * 1024 * 1024) throw new Error('仓库压缩包超过 120MB');
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, buffer);
      return buffer;
    } catch (error) {
      lastError = error as Error;
    }
  }
  throw new Error(`下载仓库失败：${lastError?.message || '未知错误'}`);
}

async function resolveBranch(ref: RepoRef): Promise<RepoRef> {
  if (ref.branch && ref.branch !== 'main') return ref;
  try {
    const info = await fetchJson<{ default_branch?: string }>(
      `https://api.github.com/repos/${ref.owner}/${ref.repo}`,
      {
        headers: {
          'User-Agent': 'AuroraHub/1.0',
          ...(config.githubToken ? { Authorization: `Bearer ${config.githubToken}` } : {}),
        },
        timeoutMs: 12000,
      },
    );
    if (info.default_branch) return { ...ref, branch: info.default_branch };
  } catch {
    // GitHub API can be rate limited; archive probing below still works.
  }
  return ref;
}

export async function loadRepoSnapshot(input: string | RepoRef, force = false): Promise<RepoSnapshot> {
  let ref = typeof input === 'string' ? parseRepoInput(input) : input;
  ref = await resolveBranch(ref);
  const key = `${ref.owner}/${ref.repo}@${ref.branch}`;
  const cached = memoryCache.get(key);
  if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL) {
    return cached;
  }

  let buffer: Buffer | null = null;
  let usedRef = ref;
  let error: Error | null = null;
  for (const candidate of [ref, { ...ref, branch: 'master' }]) {
    try {
      buffer = await downloadArchive(candidate);
      usedRef = candidate;
      break;
    } catch (caught) {
      error = caught as Error;
    }
  }
  if (!buffer) throw error || new Error('下载仓库失败');

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(new Uint8Array(buffer));
  } catch (caught) {
    throw new Error(`解压仓库失败：${(caught as Error).message}`);
  }

  const entries = Object.keys(unzipped);
  const rootPrefix = entries[0]?.split('/')[0] ? `${entries[0].split('/')[0]}/` : '';
  const files: RepoFile[] = [];
  const scripts: CatalogScript[] = [];
  let skippedLarge = 0;

  for (const entry of entries) {
    if (!isSpiderScript(entry)) continue;
    const bytes = unzipped[entry];
    if (!bytes || bytes.length > 2.5 * 1024 * 1024) {
      skippedLarge += 1;
      continue;
    }
    const relative = entry.startsWith(rootPrefix) ? entry.slice(rootPrefix.length) : entry;
    if (!relative) continue;
    let text: string;
    try {
      text = new TextDecoder('utf-8').decode(bytes);
    } catch {
      continue;
    }
    files.push({ path: relative, text, size: bytes.length });
    scripts.push(catalogEntry(relative, text, bytes.length));
    if (scripts.length >= 500) break;
  }

  scripts.sort((a, b) => a.group.localeCompare(b.group, 'zh') || a.name.localeCompare(b.name, 'zh'));
  const snapshot: RepoSnapshot = {
    repo: `${usedRef.owner}/${usedRef.repo}`,
    branch: usedRef.branch,
    files,
    scripts,
    warning: skippedLarge > 0 ? `已跳过 ${skippedLarge} 个超过 2.5MB 的脚本` : undefined,
    fetchedAt: Date.now(),
  };
  memoryCache.set(key, snapshot);
  return snapshot;
}

export async function scanRepo(input: string, force = false): Promise<CatalogResult> {
  const snapshot = await loadRepoSnapshot(input, force);
  return {
    repo: snapshot.repo,
    branch: snapshot.branch,
    scripts: snapshot.scripts,
    cached: !force && Date.now() - snapshot.fetchedAt < CACHE_TTL,
    warning: snapshot.warning,
  };
}

export async function loadRemoteScript(url: string): Promise<{ text: string; name: string }> {
  const text = await fetchText(url, {
    headers: { 'User-Agent': 'AuroraHub/1.0' },
    timeoutMs: 30000,
  });
  if (!text.trim()) throw new Error('脚本内容为空');
  if (text.length > 4 * 1024 * 1024) throw new Error('脚本超过 4MB');
  const meta = parseScriptMeta(text, '远程脚本');
  return { text, name: meta.name };
}

export interface ManifestEntry {
  name?: string;
  url: string;
  group?: string;
  env?: Record<string, string>;
}

export async function loadManifest(url: string): Promise<ManifestEntry[]> {
  const text = await fetchText(url, {
    headers: { 'User-Agent': 'AuroraHub/1.0' },
    timeoutMs: 30000,
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('清单不是合法 JSON');
  }
  const rows = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as any)?.scripts)
      ? (parsed as any).scripts
      : Array.isArray((parsed as any)?.sources)
        ? (parsed as any).sources
        : null;
  if (!rows) throw new Error('清单格式应为数组或 { scripts: [...] }');
  return rows
    .map((row: any) => ({
      name: row?.name ? String(row.name) : undefined,
      url: String(row?.url || row?.downloadURL || ''),
      group: row?.group ? String(row.group) : undefined,
      env: row?.env && typeof row.env === 'object' ? row.env : undefined,
    }))
    .filter((row: ManifestEntry) => /^https?:\/\//.test(row.url));
}

export function sourceIdFor(input: string): string {
  const digest = crypto.createHash('sha1').update(input).digest('hex').slice(0, 10);
  return `sp_${digest}`;
}
