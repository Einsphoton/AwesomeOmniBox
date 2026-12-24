import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurora-migrate-'));
process.env.AURORA_DATA_DIR = dataDir;

let store: typeof import('../src/store').store;

function source(id: string, name: string) {
  const now = new Date().toISOString();
  return {
    id, name, group: 'test', language: 'js', version: '1.0.0', indexs: true, push: false,
    enabled: true, order: 0, env: {}, dependencies: [], builtin: false,
    scriptPath: path.join(dataDir, 'spiders', `${id}.js`), createdAt: now, updatedAt: now,
  };
}

beforeAll(async () => {
  fs.mkdirSync(path.join(dataDir, 'spiders'), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'state.json'),
    JSON.stringify({
      version: 1,
      createdAt: new Date().toISOString(),
      sources: [
        source('demo', '极光示例片源'),
        source('douban', '豆瓣推荐'),
        source('4kmp', '4KMP'),
        source('hdmoli', 'HDmoli'),
        source('novideo', 'NO视频'),
        source('movie-paradise', '电影天堂'),
        { ...source('rebang', '热播'), builtin: true },
        { ...source('adopted', '旧金牌'), builtin: true, repoPath: '影视/采集/金牌.js' },
        { ...source('imported', '热播副本'), repo: 'Silent1566/OmniBox-Spider', repoPath: '影视/采集/热播.js' },
        source('custom', '热播'),
      ],
      settings: {},
      history: [{ key: 'demo:1', sourceId: 'demo' }, { key: 'movie-paradise:1', sourceId: 'movie-paradise' }],
      favorites: [{ key: '4kmp:1', sourceId: '4kmp' }, { key: 'movie-paradise:1', sourceId: 'movie-paradise' }],
    }),
  );
  ({ store } = await import('../src/store'));
});

describe('legacy source cleanup', () => {
  it('removes only the legacy seed sources on first migration', () => {
    expect(store.data.sources.map((item) => item.name)).toEqual(['电影天堂', '热播']);
    expect(store.data.history.map((item) => item.sourceId)).toEqual(['movie-paradise']);
    expect(store.data.favorites.map((item) => item.sourceId)).toEqual(['movie-paradise']);
    expect(store.data.legacyCleanupVersion).toBe(1);
  });
});

describe('builtin registration', () => {
  it('registers a local builtin without adopting an unrelated source with no repository path', async () => {
    const { seedBuiltinSources, getSource } = await import('../src/services/sources');
    seedBuiltinSources();
    expect(getSource('custom')).toMatchObject({ name: '热播', builtin: false });
    expect(getSource('liangzi')).toMatchObject({ name: '量子资源', enabled: true, indexs: true, builtin: true });
    expect(getSource('liangzi')?.scriptUrl).toBeUndefined();

    seedBuiltinSources();
    expect(store.data.sources.filter((item) => item.id === 'liangzi')).toHaveLength(1);
  });
});
