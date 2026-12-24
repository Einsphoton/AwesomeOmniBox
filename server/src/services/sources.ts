import fs from 'node:fs';
import path from 'node:path';
import type {
  ImportResult,
  ProbeResult,
  SourceInfo,
  SourceStatus,
} from '../../../shared/api';
import { config, paths } from '../env';
import { store } from '../store';
import type { StoredSource } from '../types';
import { DEMO_SCRIPT_SOURCE, DEMO_SOURCE_ID } from '../spider/demo';
import { BUILTIN_DEFINITIONS, getBuiltinScript } from '../spider/builtin';
import { compareVersions } from '../spider/version';
import { catalogEntry, parseScriptMeta, slugify } from '../spider/meta';
import { runSpider } from '../spider/runner';
import { loadManifest, loadRemoteScript, loadRepoSnapshot, sourceIdFor } from './catalog';

export function toPublicSource(source: StoredSource): SourceInfo {
  const { scriptPath: _scriptPath, ...rest } = source;
  return rest;
}

export function listSources(): SourceInfo[] {
  return [...store.data.sources]
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh'))
    .map(toPublicSource);
}

export function getSource(id: string): StoredSource | undefined {
  return store.data.sources.find((source) => source.id === id);
}

export function requireSource(id: string): StoredSource {
  const source = getSource(id);
  if (!source) {
    const error = new Error('片源不存在');
    (error as any).status = 404;
    (error as any).code = 'source_not_found';
    throw error;
  }
  return source;
}

function groupName(repoPath: string): string {
  const segments = repoPath.split('/');
  if (segments.length <= 1) return '未分组';
  return segments.slice(0, -1).join(' / ');
}

function rawGithubUrl(repo: string, branch: string, filePath: string): string {
  const [owner, name] = repo.split('/');
  const encoded = filePath.split('/').map(encodeURIComponent).join('/');
  return `https://raw.githubusercontent.com/${owner}/${name}/${branch}/${encoded}`;
}

function nextOrder(): number {
  return store.data.sources.reduce((max, source) => Math.max(max, source.order), 0) + 1;
}

function writeScript(id: string, text: string): string {
  const file = path.join(paths.spidersDir, `${id}.js`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

export function seedDemoSource(): void {
  if (store.data.sources.length > 0) return;
  const scriptPath = writeScript(DEMO_SOURCE_ID, DEMO_SCRIPT_SOURCE);
  const now = new Date().toISOString();
  const source: StoredSource = {
    id: DEMO_SOURCE_ID,
    name: '极光示例片源',
    group: '内置',
    language: 'js',
    version: '1.0.0',
    description: '开源电影与公开测试流，用来验证完整链路',
    author: 'Aurora',
    indexs: true,
    push: false,
    enabled: true,
    order: 0,
    env: {},
    dependencies: [],
    builtin: true,
    scriptPath,
    status: {
      ok: true,
      message: '内置示例，开箱即用',
      checkedAt: now,
      items: 8,
    },
    createdAt: now,
    updatedAt: now,
  };
  store.upsertSource(source);
}


/**
 * Registers bundled sources and adopts any existing imports of their scripts.
 */
export function seedBuiltinSources(): void {
  const now = new Date().toISOString();
  for (const definition of BUILTIN_DEFINITIONS) {
    const text = getBuiltinScript(definition.fileName);
    const meta = parseScriptMeta(text, definition.name);
    const byId = getSource(definition.id);
    const byPath = definition.repoPath
      ? store.data.sources.find((source) => source.repoPath === definition.repoPath)
      : undefined;
    const existing = byId || byPath;
    const repo = definition.repoPath ? 'Silent1566/OmniBox-Spider' : undefined;
    const statusMessage = definition.scriptUrl ? '内置片源 · 已启用自动更新' : '内置片源';

    if (!existing) {
      const scriptPath = writeScript(definition.id, text);
      store.upsertSource({
        id: definition.id,
        name: meta.name || definition.name,
        group: definition.group,
        language: 'js',
        version: meta.version,
        description: definition.description,
        author: meta.author,
        repo,
        repoPath: definition.repoPath,
        scriptUrl: definition.scriptUrl,
        indexs: definition.indexs,
        push: meta.push,
        enabled: true,
        order: nextOrder(),
        env: {},
        dependencies: meta.dependencies,
        builtin: true,
        scriptPath,
        status: {
          ok: true,
          message: statusMessage,
          checkedAt: now,
        },
        createdAt: now,
        updatedAt: now,
        lastCheckedAt: definition.scriptUrl ? now : undefined,
      });
      continue;
    }

    // Adopt a previously imported copy instead of creating a duplicate row.
    const existingVersion = existing.version || '0.0.0';
    const shouldRefresh =
      !fs.existsSync(existing.scriptPath) ||
      compareVersions(meta.version, existingVersion) > 0;
    if (shouldRefresh) {
      existing.scriptPath = writeScript(existing.id, text);
      existing.version = meta.version;
      existing.dependencies = meta.dependencies;
      existing.updatedAt = now;
    }
    existing.name = existing.name || meta.name || definition.name;
    existing.group = existing.group || definition.group;
    existing.description = existing.description || definition.description;
    existing.repo = existing.repo || repo;
    existing.repoPath = existing.repoPath || definition.repoPath;
    existing.scriptUrl = existing.scriptUrl || definition.scriptUrl;
    existing.builtin = true;
    existing.status = existing.status || {
      ok: true,
      message: statusMessage,
      checkedAt: now,
    };
    if (existing.scriptUrl) existing.lastCheckedAt = existing.lastCheckedAt || now;
    store.upsertSource(existing);
  }
  store.flush();
}

export interface RepoImportOptions {
  repo: string;
  paths?: string[];
  enabled?: boolean;
  env?: Record<string, string>;
}

export async function importFromRepo(options: RepoImportOptions): Promise<ImportResult> {
  const snapshot = await loadRepoSnapshot(options.repo);
  const selected = options.paths && options.paths.length > 0
    ? new Set(options.paths)
    : null;
  const files = selected
    ? snapshot.files.filter((file) => selected.has(file.path))
    : snapshot.files;
  if (files.length === 0) {
    throw new Error('没有匹配的脚本，请重新扫描仓库');
  }

  const result: ImportResult = { added: 0, updated: 0, skipped: 0, sources: [], errors: [] };
  const now = new Date().toISOString();

  for (const file of files.slice(0, 300)) {
    try {
      const meta = parseScriptMeta(file.text, path.basename(file.path).replace(/\.js$/i, ''));
      const id = sourceIdFor(`repo:${snapshot.repo}:${file.path}`);
      const scriptPath = writeScript(id, file.text);
      const existing = getSource(id);
      const source: StoredSource = {
        id,
        name: meta.name,
        group: groupName(file.path),
        language: 'js',
        version: meta.version,
        description: meta.description,
        author: meta.author,
        repo: snapshot.repo,
        repoPath: file.path,
        scriptUrl: rawGithubUrl(snapshot.repo, snapshot.branch, file.path),
        indexs: meta.indexs,
        push: meta.push,
        enabled: existing ? existing.enabled : options.enabled !== false,
        order: existing ? existing.order : nextOrder(),
        env: existing?.env || options.env || {},
        dependencies: meta.dependencies,
        scriptPath,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        status: existing?.status,
      };
      store.upsertSource(source);
      result.sources.push(toPublicSource(source));
      if (existing) result.updated += 1;
      else result.added += 1;
    } catch (error) {
      result.errors.push(`${file.path}: ${(error as Error).message}`);
      result.skipped += 1;
    }
  }
  store.flush();
  return result;
}

export interface SingleImportOptions {
  url: string;
  name?: string;
  group?: string;
  env?: Record<string, string>;
}

function upsertSingle(
  id: string,
  text: string,
  url: string,
  options: { name?: string; group?: string; env?: Record<string, string>; repo?: string; repoPath?: string },
): { source: StoredSource; existing: boolean } {
  const meta = parseScriptMeta(text, options.name || '远程脚本');
  const now = new Date().toISOString();
  const existing = getSource(id);
  const source: StoredSource = {
    id,
    name: options.name || meta.name,
    group: options.group || '自定义',
    language: 'js',
    version: meta.version,
    description: meta.description,
    author: meta.author,
    repo: options.repo,
    repoPath: options.repoPath,
    scriptUrl: url,
    indexs: meta.indexs,
    push: meta.push,
    enabled: existing ? existing.enabled : true,
    order: existing ? existing.order : nextOrder(),
    env: existing?.env || options.env || {},
    dependencies: meta.dependencies,
    scriptPath: writeScript(id, text),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    status: existing?.status,
  };
  store.upsertSource(source);
  return { source, existing: Boolean(existing) };
}

export async function importFromUrl(options: SingleImportOptions): Promise<ImportResult> {
  const result: ImportResult = { added: 0, updated: 0, skipped: 0, sources: [], errors: [] };
  const url = options.url.trim();
  if (/\.json(?:$|\?)/i.test(url)) {
    const entries = await loadManifest(url);
    if (entries.length === 0) throw new Error('清单中没有有效脚本');
    for (const entry of entries.slice(0, 100)) {
      try {
        const script = await loadRemoteScript(entry.url);
        const id = sourceIdFor(`url:${entry.url}`);
        const { source, existing } = upsertSingle(id, script.text, entry.url, {
          name: entry.name,
          group: entry.group || options.group,
          env: entry.env,
        });
        result.sources.push(toPublicSource(source));
        if (existing) result.updated += 1;
        else result.added += 1;
      } catch (error) {
        result.errors.push(`${entry.url}: ${(error as Error).message}`);
        result.skipped += 1;
      }
    }
  } else {
    const script = await loadRemoteScript(url);
    const id = sourceIdFor(`url:${url}`);
    const { source, existing } = upsertSingle(id, script.text, url, {
      name: options.name,
      group: options.group,
      env: options.env,
    });
    result.sources.push(toPublicSource(source));
    if (existing) result.updated += 1;
    else result.added += 1;
  }
  store.flush();
  return result;
}

export function updateSource(
  id: string,
  patch: Partial<Pick<SourceInfo, 'name' | 'group' | 'enabled' | 'indexs' | 'order' | 'env'>>,
): SourceInfo {
  const source = requireSource(id);
  if (typeof patch.name === 'string' && patch.name.trim()) source.name = patch.name.trim().slice(0, 60);
  if (typeof patch.group === 'string') source.group = patch.group.trim().slice(0, 60) || '未分组';
  if (typeof patch.enabled === 'boolean') source.enabled = patch.enabled;
  if (typeof patch.indexs === 'boolean') source.indexs = patch.indexs;
  if (typeof patch.order === 'number' && Number.isFinite(patch.order)) source.order = patch.order;
  if (patch.env && typeof patch.env === 'object') {
    source.env = Object.fromEntries(
      Object.entries(patch.env)
        .filter(([key, value]) => key.trim() && typeof value === 'string')
        .map(([key, value]) => [key.trim(), value.trim()]),
    );
  }
  source.updatedAt = new Date().toISOString();
  store.persist();
  return toPublicSource(source);
}

export function deleteSource(id: string): void {
  const source = requireSource(id);
  if (source.builtin) {
    const error = new Error('内置源不能删除，可以停用');
    (error as any).status = 400;
    (error as any).code = 'builtin_source';
    throw error;
  }
  store.removeSource(id);
  try {
    fs.unlinkSync(source.scriptPath);
  } catch {
    // ignore
  }
  store.flush();
}

export async function probeSource(id: string): Promise<ProbeResult> {
  const source = requireSource(id);
  const started = Date.now();
  const outcome = await runSpider<any>(
    source,
    'home',
    {},
    { from: 'web', sourceId: source.id },
    30_000,
  );
  const status: SourceStatus = {
    ok: outcome.ok,
    message: outcome.ok
      ? `首页正常，返回 ${Array.isArray(outcome.data?.list) ? outcome.data.list.length : 0} 个条目`
      : outcome.error?.message || '执行失败',
    checkedAt: new Date().toISOString(),
    latencyMs: outcome.elapsedMs,
    items: outcome.ok && Array.isArray(outcome.data?.list) ? outcome.data.list.length : 0,
  };
  source.status = status;
  store.persist();
  return {
    ok: outcome.ok,
    message: status.message,
    elapsedMs: outcome.elapsedMs,
    categories: outcome.ok && Array.isArray(outcome.data?.class) ? outcome.data.class.length : 0,
    items: status.items,
    logs: outcome.logs,
  };
}

export async function refreshSource(id: string): Promise<SourceInfo> {
  const source = requireSource(id);
  let url = source.scriptUrl;
  if (!url && source.repo && source.repoPath) {
    url = rawGithubUrl(source.repo, 'main', source.repoPath);
  }
  if (!url) throw new Error('该源没有可用的脚本地址');
  const loaded = await loadRemoteScript(url);
  const meta = parseScriptMeta(loaded.text, source.name);
  if (source.builtin && compareVersions(meta.version, source.version) < 0) {
    return toPublicSource(source);
  }
  fs.writeFileSync(source.scriptPath, loaded.text, 'utf8');
  source.name = meta.name;
  source.version = meta.version;
  source.dependencies = meta.dependencies;
  source.indexs = meta.indexs;
  source.push = meta.push;
  source.updatedAt = new Date().toISOString();
  store.persist();
  return toPublicSource(source);
}

export function installDemoIfNeeded(): void {
  seedDemoSource();
}

export function deriveNameFromUrl(url: string): string {
  try {
    const base = new URL(url).pathname.split('/').pop() || '脚本';
    return decodeURIComponent(base.replace(/\.js$/i, ''));
  } catch {
    return slugify(url) || '脚本';
  }
}
