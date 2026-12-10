import type { CatalogScript } from '../../../shared/api';

export interface ScriptMeta {
  name: string;
  version: string;
  description?: string;
  author?: string;
  downloadURL?: string;
  indexs: boolean;
  push: boolean;
  dependencies: string[];
}

const META_KEYS = new Set([
  'name',
  'version',
  'description',
  'author',
  'downloadurl',
  'indexs',
  'push',
  'dependencies',
]);

export function parseScriptMeta(source: string, fallbackName = '未命名源'): ScriptMeta {
  const meta: ScriptMeta = {
    name: fallbackName,
    version: '0.0.0',
    indexs: false,
    push: false,
    dependencies: [],
  };
  const lines = source.split(/\r?\n/, 70).slice(0, 60);
  for (const line of lines) {
    const match = /^\s*(?:\/\/|#)\s*@([A-Za-z][\w-]*)\s*:?\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (!META_KEYS.has(key)) continue;
    const value = match[2].replace(/\s*\/\/\s*$/, '').trim();
    if (!value) continue;
    switch (key) {
      case 'name':
        meta.name = value;
        break;
      case 'version':
        meta.version = value;
        break;
      case 'description':
        meta.description = value;
        break;
      case 'author':
        meta.author = value;
        break;
      case 'downloadurl':
        meta.downloadURL = value;
        break;
      case 'indexs':
        meta.indexs = value.startsWith('1');
        break;
      case 'push':
        meta.push = value.startsWith('1');
        break;
      case 'dependencies':
        meta.dependencies = value
          .split(/[,，\s]+/)
          .map((item) => item.trim())
          .filter(Boolean);
        break;
      default:
        break;
    }
  }
  return meta;
}

export function catalogEntry(
  path: string,
  source: string,
  size?: number,
): CatalogScript {
  const clean = path.replace(/\\/g, '/');
  const segments = clean.split('/');
  const file = segments[segments.length - 1] || clean;
  const group = segments.length > 1 ? segments.slice(0, -1).join(' / ') : '未分组';
  const meta = parseScriptMeta(source, file.replace(/\.(js|py)$/i, ''));
  return {
    path: clean,
    name: meta.name,
    group,
    version: meta.version,
    description: meta.description,
    author: meta.author,
    indexs: meta.indexs,
    push: meta.push,
    dependencies: meta.dependencies,
    size,
  };
}

export function isSpiderScript(path: string): boolean {
  const lower = path.toLowerCase();
  if (!/\.(js|py)$/.test(lower)) return false;
  if (/(^|\/)(tests?|node_modules|\.github)\//.test(lower)) return false;
  if (/package-lock|package\.json/.test(lower)) return false;
  return true;
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase();
}
