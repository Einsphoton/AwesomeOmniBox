import vm from 'node:vm';
import * as cheerio from 'cheerio';
import { describe, expect, it, vi } from 'vitest';
import { getBuiltinScript } from '../src/spider/builtin';

const vod = { vod_id: 42, vod_name: '测试影片', type_id: 7, vod_pic: 'https://images.example/poster.jpg' };
const catalog = {
  statusCode: 200,
  body: JSON.stringify({ code: 1, page: 1, pagecount: 4, list: [vod] }),
};
const invalid = { statusCode: 200, body: '<html>Unavailable</html>' };
const library = {
  statusCode: 200,
  body: `
    <div class="module-item">
      <a class="module-item-title" href="https://renren.pro/play/42">测试影片</a>
      <img data-src="/poster.jpg" alt="测试影片">
      <div class="module-item-text">已完结</div>
    </div>
    <div id="page"><a class="page-next" href="/list/all?page=2">下一页</a></div>`,
};

function loadSpider(name: string, env: Record<string, string> = {}) {
  const request = vi.fn<(url: string, options: { timeout: number }) => Promise<{ statusCode: number; body: string }>>();
  const cache = new Map<string, unknown>();
  type Page = { list: { vod_id: string; vod_name: string; vod_pic: string }[]; pagecount: number };
  const module = { exports: {} as {
    home(): Promise<Page>;
    category(params: { categoryId: string; page?: number; filters?: Record<string, string> }): Promise<Page>;
    search(params: { keyword: string; page?: number }): Promise<Page>;
  } };
  const sdk = {
    request,
    log: vi.fn(),
    getCache: async (key: string) => cache.get(key),
    setCache: async (key: string, value: unknown) => cache.set(key, value),
  };
  const dependencies = { omnibox_sdk: sdk, spider_runner: { run: () => {} }, cheerio };
  vm.runInNewContext(getBuiltinScript(name), {
    module, process: { env }, URL, URLSearchParams, Buffer, require: (name: keyof typeof dependencies) => dependencies[name],
  });
  const urls = () => request.mock.calls.map(([url]) => new URL(url));
  const timeoutBudget = () => request.mock.calls.reduce((total, [, options]) => total + options.timeout, 0);
  return { ...module.exports, request, urls, timeoutBudget };
}

describe('built-in catalog recovery', () => {
  it('uses the official Liangzi backup with the original query after a timeout', async () => {
    const spider = loadSpider('liangzi.js');
    spider.request.mockRejectedValueOnce(new Error('network timeout')).mockResolvedValueOnce(catalog);
    expect((await spider.category({ categoryId: '7', page: 3 })).list[0].vod_id).toBe('42');
    expect(spider.urls().map((url) => url.hostname)).toEqual(['lzzyapi.com', 'cj.lziapi.com']);
    for (const url of spider.urls()) {
      expect(Object.fromEntries(url.searchParams)).toEqual({ ac: 'detail', t: '7', pg: '3' });
    }
    expect(spider.timeoutBudget()).toBeLessThan(18000);
  });

  it('uses only the configured Liangzi endpoint', async () => {
    const spider = loadSpider('liangzi.js', { SITE_API: 'https://custom.example/vod?key=42' });
    spider.request.mockResolvedValue(invalid);
    await expect(spider.home()).rejects.toThrow('量子资源采集接口暂时无法连接');
    expect(spider.urls().map((url) => url.toString())).toEqual(['https://custom.example/vod?key=42&ac=list&pg=1']);
  });

  it('loads Ruyi covers from the winning catalog response within the home budget', async () => {
    const spider = loadSpider('ruyi.js');
    spider.request.mockRejectedValueOnce(new Error('network timeout')).mockResolvedValueOnce(invalid)
      .mockResolvedValueOnce(catalog);
    expect((await spider.home()).list[0].vod_pic).toEqual(vod.vod_pic);
    expect(spider.urls().map((url) => url.hostname)).toEqual(['cj.rytvapi.com', 'bycj.rytvapi.com', 'cj.rycjapi.com']);
    expect(spider.urls().map((url) => url.searchParams.get('ac'))).toEqual(['detail', 'detail', 'detail']);
    expect(spider.timeoutBudget()).toBeLessThan(18000);
  });

  it('preserves a valid empty Ruyi result and the selected filter', async () => {
    const spider = loadSpider('ruyi.js');
    spider.request.mockResolvedValue({ statusCode: 200, body: '{"code":1,"list":[]}' });
    expect((await spider.category({ categoryId: '1', page: 3, filters: { type: '47' } })).list).toEqual([]);
    expect(spider.urls()).toHaveLength(1);
    expect(Object.fromEntries(spider.urls()[0].searchParams)).toEqual({ ac: 'detail', t: '47', pg: '3', pagesize: '20' });
  });

  it('falls back to the alternate Renren host and reuses the first page for the catalog', async () => {
    const spider = loadSpider('renren-pro.js');
    spider.request.mockResolvedValueOnce(invalid).mockResolvedValueOnce(library);
    expect((await spider.home()).list).toEqual([{
      vod_id: 'play/42', vod_name: '测试影片', vod_pic: 'https://renren.pro/poster.jpg', vod_remarks: '已完结',
    }]);
    expect((await spider.category({ categoryId: 'all' })).pagecount).toBe(2);
    expect(spider.urls().map((url) => url.toString())).toEqual([
      'https://www.renren.pro/list/all', 'https://renren.pro/list/all',
    ]);
    expect(spider.timeoutBudget()).toBeLessThan(18000);
  });

  it('distinguishes an upstream Renren failure from a search with zero results', async () => {
    const spider = loadSpider('renren-pro.js');
    spider.request.mockResolvedValueOnce({ statusCode: 200, body: '<div class="search-stat"><b class="mac_total">0</b></div>' })
      .mockRejectedValue(new Error('connection reset'));
    expect((await spider.search({ keyword: '测试影片' })).list).toEqual([]);
    expect(spider.urls()).toHaveLength(1);
    await expect(spider.category({ categoryId: 'all' })).rejects.toThrow('人人影视PRO暂时无法加载');
    await expect(spider.search({ keyword: '测试影片' })).rejects.toThrow('人人影视PRO暂时无法加载');
  });
});
