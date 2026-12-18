import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

process.env.AURORA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aurora-rating-'));

vi.mock('../src/http', () => ({ fetchJson: vi.fn() }));

it('uses Douban only for an unambiguous title and year and reuses the score on listings', async () => {
  const { fetchJson } = await import('../src/http');
  const { matchingSubject, lookupRating, withCachedRating } = await import('../src/services/ratings');
  const vod = { vod_id: '1', source_id: 'test', vod_name: '英雄本色', vod_year: '1986', vod_douban_score: '' };
  const suggestions = [
    { id: '1297574', title: '英雄本色', year: '1986' },
    { id: '26012190', title: '英雄本色', year: '2017' },
    { id: '1297862', title: '英雄本色2', year: '1987' },
  ];
  expect(matchingSubject(vod, suggestions)).toBe('1297574');
  expect(matchingSubject({ ...vod, vod_year: '' }, suggestions)).toBeUndefined();
  expect(matchingSubject({ ...vod, vod_year: '1987' }, suggestions)).toBeUndefined();

  vi.mocked(fetchJson).mockResolvedValueOnce(suggestions).mockResolvedValueOnce({
    r: 0, subject: { id: '1297574', rate: '8.6' },
  });
  expect(await lookupRating(vod)).toEqual({ score: '8.6', doubanId: '1297574' });
  expect(withCachedRating({ ...vod, vod_year: '' })).toMatchObject({
    vod_douban_score: '8.6', vod_douban_id: '1297574',
  });
  expect(withCachedRating({ ...vod, vod_douban_score: '8.7' }).vod_douban_score).toBe('8.7');
  expect(fetchJson).toHaveBeenCalledTimes(2);
});

it('matches titles when the embedded runtime lacks Unicode property escapes', async () => {
  vi.resetModules();
  const NativeRegExp = RegExp;
  const regexp = vi.spyOn(globalThis, 'RegExp').mockImplementation((pattern, flags) => {
    if (typeof pattern === 'string' && pattern.includes('\\p{')) {
      throw new SyntaxError('Invalid property name in character class');
    }
    return new NativeRegExp(pattern, flags);
  });
  const { matchingSubject } = await import('../src/services/ratings').finally(() => regexp.mockRestore());

  const vod = { vod_id: '1', source_id: 'test', vod_name: '《ＰＳＹＣＨＯ－ＰＡＳＳ》　心理测量者', vod_year: '2012' };
  expect(matchingSubject(vod, [{ id: '10527275', title: 'Psycho Pass：心理测量者', year: '2012' }])).toBe('10527275');
});
