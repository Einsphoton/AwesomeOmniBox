import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEMO_SCRIPT_SOURCE } from '../src/spider/demo';
import type { StoredSource } from '../src/types';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurora-test-'));
process.env.AURORA_DATA_DIR = dataDir;
process.env.AURORA_RUNTIME = 'inline';

let runInlineSpider: typeof import('../src/spider/inline').runInlineSpider;
let source: StoredSource;

beforeAll(async () => {
  fs.mkdirSync(path.join(dataDir, 'cache'), { recursive: true });
  const scriptPath = path.join(dataDir, 'demo.js');
  fs.writeFileSync(scriptPath, DEMO_SCRIPT_SOURCE);
  source = {
    id: 'demo',
    name: '极光示例片源',
    group: '内置',
    language: 'js',
    version: '1.0.0',
    indexs: true,
    push: false,
    enabled: true,
    order: 0,
    env: {},
    dependencies: [],
    scriptPath,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  ({ runInlineSpider } = await import('../src/spider/inline'));
});

describe('inline OmniBox runner', () => {
  it('runs the demo home handler', async () => {
    const outcome = await runInlineSpider<any>(source, 'home', {}, { from: 'web', sourceId: 'demo' }, 15_000);
    expect(outcome.ok).toBe(true);
    expect(outcome.data.class.length).toBeGreaterThan(3);
    expect(outcome.data.list).toHaveLength(8);
  });

  it('combines year and region in categories and exposes both in search results', async () => {
    const context = { from: 'web' as const, sourceId: 'demo' };
    const category = await runInlineSpider<any>(source, 'category', {
      categoryId: 'all', filters: { year: '2012', area: '荷兰' },
    }, context, 5000);
    expect(category.data.list.map((item: any) => item.vod_name)).toEqual(['钢铁之泪']);
    const search = await runInlineSpider<any>(source, 'search', { keyword: '钢铁之泪' }, context, 5000);
    expect(search.data.list).toEqual([expect.objectContaining({ vod_year: '2012', vod_area: '荷兰' })]);
  });

  it('runs detail and play end to end', async () => {
    const detail = await runInlineSpider<any>(
      source,
      'detail',
      { videoId: 'big-buck-bunny' },
      { from: 'web', sourceId: 'demo' },
      15_000,
    );
    expect(detail.ok).toBe(true);
    expect(detail.data.list[0].vod_name).toBe('大雄兔');
    const playId = detail.data.list[0].vod_play_sources[0].episodes[0].playId;
    const play = await runInlineSpider<any>(source, 'play', { playId }, { from: 'web', sourceId: 'demo' }, 15_000);
    expect(play.ok).toBe(true);
    expect(play.data.urls[0].url).toContain('m3u8');
  });

  it('reports a clear error for an unimplemented handler', async () => {
    const outcome = await runInlineSpider(source, 'unknown', {}, { from: 'web', sourceId: 'demo' }, 5000);
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe('method_not_supported');
  });
});
