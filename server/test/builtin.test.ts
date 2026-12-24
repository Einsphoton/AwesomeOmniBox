import { describe, expect, it } from 'vitest';
import { BUILTIN_DEFINITIONS, getBuiltinScript } from '../src/spider/builtin';
import { parseScriptMeta } from '../src/spider/meta';
import { compareVersions } from '../src/spider/version';

describe('builtin spider sources', () => {
  it('bundles 电影天堂 with a usable header', () => {
    const definition = BUILTIN_DEFINITIONS.find((item) => item.id === 'movie-paradise');
    expect(definition).toBeTruthy();
    const script = getBuiltinScript(definition!.fileName);
    const meta = parseScriptMeta(script, definition!.name);
    expect(meta.name).toBe('电影天堂');
    expect(meta.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(script).toContain('module.exports');
    expect(script).toContain('omnibox_sdk');
  });

  it('bundles the default film, TV and anime sources', () => {
    expect(BUILTIN_DEFINITIONS.map((item) => item.name)).toEqual([
      '电影天堂', '荐片APP', 'girigiri爱动漫', '毒舌03', 'HDmoli', '量子资源', '如意资源', '人人影视PRO',
    ]);
    for (const definition of BUILTIN_DEFINITIONS) {
      const meta = parseScriptMeta(getBuiltinScript(definition.fileName), definition.name);
      expect(meta.name).toBe(definition.name);
      expect(meta.version).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it('compares spider versions numerically', () => {
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1);
    expect(compareVersions('1.0.9', '1.0.10')).toBe(-1);
    expect(compareVersions('v1.2.0', '1.2')).toBe(0);
  });
});
