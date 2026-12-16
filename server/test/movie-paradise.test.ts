import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { getBuiltinScript } from '../src/spider/builtin';

const host = 'https://caiji.dyttzyapi.com';
const backup = 'https://api.dyttcj.com';
const vod = { vod_id: '42', vod_name: '测试影片', type_id: 6 };
const success = (list = [vod]) => ({ statusCode: 200, body: JSON.stringify({ code: 1, list }) });
const unavailable = { statusCode: 503, body: '' };

function loadSpider(siteApi?: string) {
  const request = vi.fn<(url: string, options: { timeout: number }) => Promise<{ statusCode: number; body: string }>>();
  const cache = new Map<string, unknown>();
  const module = { exports: {} as {
    home(): Promise<{ class: { type_id: string }[]; list: { vod_id: string }[] }>;
    category(params: { categoryId: string; page: number; filters?: Record<string, string> }): Promise<{ list: { vod_id: string }[] }>;
  } };
  const sdk = {
    request,
    log: vi.fn(),
    getCache: async (key: string) => cache.get(key),
    setCache: async (key: string, value: unknown) => cache.set(key, value),
  };
  vm.runInNewContext(getBuiltinScript('movie-paradise.js'), {
    module,
    process: { env: { SITE_API: siteApi } },
    URL,
    require: (name: string) => name === 'omnibox_sdk' ? sdk : { run: () => {} },
  });
  return { ...module.exports, request };
}

describe('电影天堂 network recovery', () => {
  it('loads home and categories through the backup after a connection error or invalid response', async () => {
    const spider = loadSpider();
    spider.request.mockRejectedValueOnce(new Error('network timeout')).mockResolvedValueOnce(success())
      .mockResolvedValueOnce({ statusCode: 200, body: '<html>Unavailable</html>' }).mockResolvedValueOnce(success());
    const home = await spider.home();
    expect(home.class.map((category) => category.type_id)).toContain('1');
    expect(home.list[0].vod_id).toBe('42');
    const category = await spider.category({ categoryId: '1', page: 2, filters: { cate: '6' } });
    expect(category.list[0].vod_id).toBe('42');
    const urls = spider.request.mock.calls.map(([url]) => new URL(url));
    expect(urls.map((url) => url.origin)).toEqual([host, backup, host, backup]);
    expect(urls[3].searchParams.get('t')).toBe('6');
    expect(urls[3].searchParams.get('pg')).toBe('2');
  });

  it('uses the last successful home list during an outage and reports failure with no cache', async () => {
    const spider = loadSpider();
    spider.request.mockResolvedValue(unavailable);
    await expect(spider.home()).rejects.toThrow('电影天堂采集接口暂时无法连接');
    spider.request.mockResolvedValueOnce(success());
    const home = await spider.home();
    expect(home.list).toHaveLength(1);
    expect(await spider.home()).toEqual(home);
    await expect(spider.category({ categoryId: '1', page: 1 })).rejects.toThrow('电影天堂采集接口暂时无法连接');
  });

  it('keeps a custom endpoint and does not retry a valid empty category', async () => {
    const spider = loadSpider('https://custom.example/vod');
    spider.request.mockRejectedValueOnce(new Error('network timeout')).mockResolvedValue(success([]));
    const result = await spider.category({ categoryId: '17', page: 1 });
    expect(result.list).toHaveLength(0);
    expect(spider.request.mock.calls.map(([url]) => new URL(url).origin))
      .toEqual(['https://custom.example', 'https://custom.example']);
  });
});
