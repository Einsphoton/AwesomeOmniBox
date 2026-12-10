import { describe, expect, it } from 'vitest';
import { catalogEntry, isSpiderScript, parseScriptMeta, slugify } from '../src/spider/meta';

const SCRIPT = `// @name 测试源
// @author Aurora
// @description 一个用于测试的脚本
// @version 1.2.3
// @indexs 1
// @push 0
// @dependencies axios, cheerio
const x = 1;
`;

describe('spider metadata parser', () => {
  it('parses every annotation used by OmniBox', () => {
    const meta = parseScriptMeta(SCRIPT);
    expect(meta).toMatchObject({
      name: '测试源',
      author: 'Aurora',
      description: '一个用于测试的脚本',
      version: '1.2.3',
      indexs: true,
      push: false,
      dependencies: ['axios', 'cheerio'],
    });
  });

  it('only reads the first 60 lines', () => {
    const meta = parseScriptMeta(`${'\n'.repeat(80)}// @name late\n// @version 9.9.9`);
    expect(meta.name).toBe('未命名源');
    expect(meta.version).toBe('0.0.0');
  });

  it('builds a catalog entry with group and fallback name', () => {
    const entry = catalogEntry('影视/采集/测试.js', SCRIPT);
    expect(entry.group).toBe('影视 / 采集');
    expect(entry.path).toBe('影视/采集/测试.js');
    expect(entry.name).toBe('测试源');
  });

  it('filters non-spider files', () => {
    expect(isSpiderScript('影视/采集/a.js')).toBe(true);
    expect(isSpiderScript('tests/a.test.js')).toBe(false);
    expect(isSpiderScript('package.json')).toBe(false);
    expect(isSpiderScript('a.py')).toBe(true);
  });

  it('slugifies names safely', () => {
    expect(slugify('Hello World / 测试')).toBe('hello-world-测试');
  });
});
