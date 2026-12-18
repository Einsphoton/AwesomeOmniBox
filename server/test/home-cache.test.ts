import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aurora-home-'));
process.env.AURORA_DATA_DIR = dataDir;

vi.mock('../src/spider/runner', () => ({ runSpider: vi.fn() }));

it('returns fast sources before slow ones, coalesces requests and retains good results on failure and restart', async () => {
  const { aggregatedHome } = await import('../src/services/aggregate');
  const { store } = await import('../src/store');
  const { runSpider } = await import('../src/spider/runner');
  const now = new Date().toISOString();
  for (const [order, id] of ['quick', 'slow'].entries()) {
    store.upsertSource({
      id, order, name: id, group: 'test', language: 'js', version: '1',
      enabled: true, indexs: true, push: false, env: {}, dependencies: [],
      scriptPath: path.join(dataDir, id), createdAt: now, updatedAt: now,
    });
  }
  const result = (id: string) => ({
    ok: true, logs: [], elapsedMs: 10,
    data: { list: [{ vod_id: id, vod_name: id, vod_pic: 'https://example.com/poster.jpg', vod_douban_score: '0.0' }] },
  });
  let finish!: (data: ReturnType<typeof result>) => void;
  const slow = new Promise<ReturnType<typeof result>>((resolve) => { finish = resolve; });
  const runner = vi.mocked(runSpider);
  runner.mockImplementation(async (source) => source.id === 'quick' ? result(source.id) : slow);

  expect(await aggregatedHome(false, true)).toMatchObject({ sections: [], pending: true });
  await vi.waitFor(async () => {
    const partial = await aggregatedHome(false, true);
    expect(partial).toMatchObject({ featured: [{ vod_id: 'quick', vod_douban_score: '' }], pending: true });
  });
  expect(runner).toHaveBeenCalledTimes(2);
  finish(result('slow'));
  await vi.waitFor(async () => expect((await aggregatedHome(false, true)).pending).toBeUndefined());

  runner.mockResolvedValue({ ok: false, logs: [], elapsedMs: 5, error: { code: 'unavailable', message: 'offline' } });
  const refresh = await aggregatedHome(true);
  expect(refresh.featured.map((vod) => vod.vod_id)).toEqual(['quick', 'slow']);

  store.flush();
  vi.resetModules();
  const restarted = await import('../src/services/aggregate');
  const restored = await restarted.aggregatedHome(false, true);
  expect(restored.featured.map((vod) => vod.vod_id)).toEqual(['quick', 'slow']);
  expect(runner).toHaveBeenCalledTimes(4);
});
