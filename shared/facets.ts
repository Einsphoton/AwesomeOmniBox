import type { FilterDef, VodItem } from './api';

const aliases: Record<string, string> = {
  国产: '中国大陆', 中国: '中国大陆', 内地: '中国大陆', 大陆: '中国大陆',
  香港: '中国香港', 港剧: '中国香港', 台湾: '中国台湾', 澳门: '中国澳门',
  日韩: '日韩', 美剧: '美国', 'United States': '美国', USA: '美国',
  'United Kingdom': '英国', UK: '英国', Japan: '日本', Korea: '韩国',
};

export function releaseYear(value?: string): string {
  return value?.match(/(?<!\d)(18|19|20)\d{2}(?!\d)/)?.[0] ?? '';
}

export function regions(value?: string): string[] {
  return [...new Set((value || '').split(/[/、，,；;|]+/)
    .map((part) => part.trim())
    .filter((part) => part && !/^(未知|地区|其他|无|--?|<nil>|N\/A|null)$/i.test(part))
    .map((part) => Object.hasOwn(aliases, part) ? aliases[part] : part))];
}

export function matchesFacets(vod: VodItem, year: string, area: string): boolean {
  return (!year || releaseYear(vod.vod_year) === year)
    && (!area || regions(vod.vod_area).includes(area));
}

export function missingCategoryFilters(definitions: FilterDef[], items: VodItem[]): FilterDef[] {
  const current = new Date().getFullYear();
  const years = [...new Set([
    ...Array.from({ length: 30 }, (_, index) => String(current - index)),
    ...items.map((vod) => releaseYear(vod.vod_year)).filter(Boolean),
  ])].sort((a, b) => Number(b) - Number(a));
  const areas = [...new Set([
    '中国大陆', '中国香港', '中国台湾', '中国澳门', '美国', '英国', '日本', '韩国',
    '法国', '德国', '印度', '泰国', '加拿大', '澳大利亚', ...items.flatMap((vod) => regions(vod.vod_area)),
  ])];
  return [
    { key: '_year', name: '年份', value: years.map((value) => ({ name: value, value })) },
    { key: '_area', name: '地区', value: areas.map((value) => ({ name: value, value })) },
  ].filter((fallback, index) => !definitions.some((item) =>
    item.value?.some((option) => option.value && option.value !== 'all' && option.name !== '全部')
    && (index === 0 ? /year|年份|年代/i : /area|region|country|地区|国家/i).test(item.key + item.name),
  ));
}
