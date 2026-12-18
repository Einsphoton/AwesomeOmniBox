import fs from 'node:fs';
import path from 'node:path';
import type { DoubanRating, VodItem } from '../../../shared/api';
import { validRating } from '../../../shared/rating';
import { paths } from '../env';
import { fetchJson } from '../http';

interface Suggestion {
  id: string;
  title: string;
  sub_title?: string;
  year?: string;
}

interface RatingEntry {
  expiresAt: number;
  rating: DoubanRating | null;
}

const cachePath = path.join(paths.cacheDir, 'douban-ratings.json');
const DAY = 24 * 60 * 60_000;
const entries = new Map<string, RatingEntry>();
const pending = new Map<string, Promise<DoubanRating | null>>();
let retryAt = 0;

try {
  const now = Date.now();
  const saved: Array<[string, RatingEntry]> = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  for (const [key, entry] of saved) if (entry.expiresAt > now) entries.set(key, entry);
} catch {
  // The cache is optional.
}

function titleKey(title: unknown): string {
  return normalizeTitle(String(title ?? '')).toLowerCase();
}

const normalizeTitle = (() => {
  try {
    const punctuation = new RegExp('[\\p{P}\\p{Z}\\p{Cf}\\s]', 'gu');
    return (title: string) => title.normalize('NFKC').replace(punctuation, '');
  } catch {
    // Android's embedded Node is built without ICU. Fold full-width ASCII and strip common title punctuation.
    const punctuation = /[\s!"#%&'()*,.\/:;?@[\\\]_{}\u00ad\u00b7\u2000-\u202f\u2060\u3000-\u3003\u3008-\u3011\u3014-\u301f\u30fb-]/g;
    return (title: string) => title
      .replace(/[\uff01-\uff5e]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
      .replace(punctuation, '');
  }
})();

function titleOf(vod: VodItem): string {
  return vod.vod_name.replace(/\s*[（(][12]\d{3}[）)]\s*$/, '').trim();
}

function yearOf(vod: VodItem): string {
  return /^[12]\d{3}$/.test(vod.vod_year?.trim() || '') ? vod.vod_year!.trim() : '';
}

export function matchingSubject(vod: VodItem, suggestions: Suggestion[]): string | undefined {
  const title = titleKey(titleOf(vod));
  const year = yearOf(vod);
  const matches = new Set(suggestions
    .filter((item) => item && /^\d+$/.test(item.id) && (!year || item.year === year) &&
      [titleKey(item.title), titleKey(item.sub_title)].includes(title))
    .map((item) => item.id));
  return matches.size === 1 ? matches.values().next().value : undefined;
}

function queryKey(vod: VodItem): string {
  return JSON.stringify([titleKey(titleOf(vod)), yearOf(vod)]);
}

function sourceKey(vod: VodItem): string {
  return JSON.stringify([vod.source_id, vod.vod_id, titleKey(titleOf(vod))]);
}

function entryFor(key: string): RatingEntry | undefined {
  const entry = entries.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry;
  entries.delete(key);
}

function saveEntry(key: string, entry: RatingEntry): void {
  entries.delete(key);
  entries.set(key, entry);
  if (entries.size > 2500) entries.delete(entries.keys().next().value!);
}

function persistRatings(): void {
  try {
    fs.writeFileSync(`${cachePath}.tmp`, JSON.stringify([...entries]));
    fs.renameSync(`${cachePath}.tmp`, cachePath);
  } catch {
    // Continue using in-memory results.
  }
}

export function withCachedRating<T extends VodItem>(vod: T): T {
  if (validRating(vod.vod_douban_score)) return vod;
  const rating = (entryFor(sourceKey(vod)) || entryFor(queryKey(vod)))?.rating;
  return rating ? { ...vod, vod_douban_score: rating.score, vod_douban_id: rating.doubanId } : vod;
}

const doubanUrl = 'https://movie.douban.com';
const requestOptions = {
  timeoutMs: 3000,
  headers: { Referer: `${doubanUrl}/`, 'User-Agent': 'Mozilla/5.0' },
};

async function findRating(vod: VodItem): Promise<DoubanRating | null> {
  const title = encodeURIComponent(titleOf(vod));
  const suggestions = await fetchJson<Suggestion[]>(`${doubanUrl}/j/subject_suggest?q=${title}`, requestOptions);
  if (!Array.isArray(suggestions)) throw new Error('豆瓣搜索响应无效');
  const id = matchingSubject(vod, suggestions);
  if (!id) return null;

  const abstract = await fetchJson<{ r: number; subject?: { id: string; rate?: string } }>(
    `${doubanUrl}/j/subject_abstract?subject_id=${id}`, requestOptions,
  );
  if (abstract.r !== 0 || abstract.subject?.id !== id) throw new Error('豆瓣条目响应无效');
  const score = validRating(abstract.subject.rate);
  return score ? { score, doubanId: id } : null;
}

export async function lookupRating(vod: VodItem): Promise<DoubanRating | null> {
  if (validRating(vod.vod_douban_score)) {
    return /^\d+$/.test(vod.vod_douban_id || '')
      ? { score: vod.vod_douban_score!, doubanId: vod.vod_douban_id! }
      : null;
  }
  if (!titleKey(titleOf(vod)) || titleOf(vod).length > 120) return null;
  const bySource = entryFor(sourceKey(vod));
  if (bySource) return bySource.rating;

  const key = queryKey(vod);
  let entry = entryFor(key);
  if (!entry) {
    let task = pending.get(key);
    if (!task) {
      if (Date.now() < retryAt || pending.size >= 3) return null;
      task = findRating(vod).then((rating) => {
        saveEntry(key, { expiresAt: Date.now() + (rating ? 14 * DAY : DAY), rating });
        return rating;
      }).catch(() => {
        retryAt = Date.now() + 30_000;
        return null;
      }).finally(() => pending.delete(key));
      pending.set(key, task);
    }
    await task;
    entry = entryFor(key);
  }
  if (entry?.rating) saveEntry(sourceKey(vod), entry);
  if (entry) persistRatings();
  return entry?.rating ?? null;
}
