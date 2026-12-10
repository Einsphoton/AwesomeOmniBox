import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const here =
  typeof __dirname !== 'undefined'
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

export function findRepoRoot(start = here): string {
  let dir = start;
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export const REPO_ROOT = findRepoRoot();

function envPath(name: string, fallback: string): string {
  const value = process.env[name];
  if (!value) return fallback;
  return path.isAbsolute(value) ? value : path.resolve(REPO_ROOT, value);
}

export const config = {
  repoRoot: REPO_ROOT,
  port: Number(process.env.PORT || process.env.AURORA_PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  dataDir: envPath('AURORA_DATA_DIR', path.join(REPO_ROOT, 'data')),
  webDir: envPath('AURORA_WEB_DIR', path.join(REPO_ROOT, 'web/dist')),
  assetsDir: envPath('AURORA_ASSETS_DIR', path.join(REPO_ROOT, 'web/public')),
  runtime: (process.env.AURORA_RUNTIME || 'process') as 'process' | 'inline',
  localOnly: process.env.AURORA_LOCAL_ONLY === '1',
  version: process.env.AURORA_VERSION || '1.0.0',
  publicBaseUrl: process.env.AURORA_PUBLIC_URL || '',
  githubToken: process.env.GITHUB_TOKEN || '',
  githubMirror: process.env.GITHUB_MIRROR || 'https://gh-proxy.com/',
  seedDemo: process.env.AURORA_SEED_DEMO === '1',
  proxy: process.env.AURORA_HTTP_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '',
  sourceTimeoutMs: Number(process.env.SOURCE_TIMEOUT_MS || 25000),
  homeCacheTtlMs: Number(process.env.HOME_CACHE_TTL_MS || 5 * 60_000),
  maxConcurrentSpiders: Number(process.env.MAX_CONCURRENT_SPIDERS || 4),
  nodeBin: process.env.AURORA_NODE_BIN || process.execPath,
  logLevel: process.env.LOG_LEVEL || 'info',
};

export const paths = {
  stateFile: path.join(config.dataDir, 'state.json'),
  cacheDir: path.join(config.dataDir, 'cache'),
  spidersDir: path.join(config.dataDir, 'spiders'),
  depsDir: path.join(config.dataDir, 'deps'),
  logsDir: path.join(config.dataDir, 'logs'),
  sdkDir: path.join(REPO_ROOT, 'server/src/spider/sdk'),
  nodeModules: path.join(REPO_ROOT, 'node_modules'),
};

export function ensureDirs(): void {
  for (const dir of [
    config.dataDir,
    paths.cacheDir,
    paths.spidersDir,
    paths.depsDir,
    paths.logsDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
