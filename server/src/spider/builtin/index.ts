import { BUILTIN_SCRIPTS } from './generated';

export interface BuiltinSourceDefinition {
  id: string;
  name: string;
  group: string;
  fileName: string;
  scriptUrl?: string;
  repoPath?: string;
  indexs: boolean;
  description: string;
}

/**
 * First-party seed sources. The script bodies are embedded at build time so
 * Docker and the standalone Android engine can work without network access.
 */
export const BUILTIN_DEFINITIONS: BuiltinSourceDefinition[] = [
  {
    id: 'movie-paradise',
    name: '电影天堂',
    group: '内置 / 采集',
    fileName: 'movie-paradise.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%BD%B1%E8%A7%86/%E9%87%87%E9%9B%86/%E7%94%B5%E5%BD%B1%E5%A4%A9%E5%A0%82.js',
    repoPath: '影视/采集/电影天堂.js',
    indexs: true,
    description: '内置采集源 · 支持自动更新 · 来源 Silent1566/OmniBox-Spider',
  },
  {
    id: 'jianpian',
    name: '荐片APP',
    group: '内置 / 综合',
    fileName: 'jianpian.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%BD%B1%E8%A7%86/%E9%87%87%E9%9B%86/%E8%8D%90%E7%89%87.js',
    repoPath: '影视/采集/荐片.js',
    indexs: true,
    description: '内置综合源 · 电影/剧集/综艺/动漫/纪录片 · 来源 Silent1566/OmniBox-Spider',
  },
  {
    id: 'girigiri',
    name: 'girigiri爱动漫',
    group: '内置 / 日本动漫',
    fileName: 'girigiri.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%8A%A8%E6%BC%AB/girigiri%E7%88%B1%E5%8A%A8%E6%BC%AB.js',
    repoPath: '动漫/girigiri爱动漫.js',
    indexs: true,
    description: '日本动画 · 日番 / 剧场版 · 来源 Silent1566/OmniBox-Spider',
  },
  {
    id: 'dushe03',
    name: '毒舌03',
    group: '内置 / 电影',
    fileName: 'dushe03.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%BD%B1%E8%A7%86/%E9%87%87%E9%9B%86/%E6%AF%92%E8%88%8C03.js',
    repoPath: '影视/采集/毒舌03.js',
    indexs: true,
    description: '电影与剧集 · 可按香港及八九十年代年份筛选 · 来源 Silent1566/OmniBox-Spider',
  },
  {
    id: 'hdmoli',
    name: 'HDmoli',
    group: '内置 / 综合',
    fileName: 'hdmoli.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%BD%B1%E8%A7%86/%E9%87%87%E9%9B%86/HDmoli.js',
    repoPath: '影视/采集/HDmoli.js',
    indexs: true,
    description: '电影 / 剧集 / 动画 · 片源提供部分豆瓣评分 · 来源 Silent1566/OmniBox-Spider',
  },
  {
    id: 'liangzi',
    name: '量子资源',
    group: '内置 / 采集',
    fileName: 'liangzi.js',
    indexs: true,
    description: '电影 / 电视剧 · 按类型浏览 · 支持 HLS 直链',
  },
  {
    id: 'ruyi',
    name: '如意资源',
    group: '内置 / 采集',
    fileName: 'ruyi.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%BD%B1%E8%A7%86/%E9%87%87%E9%9B%86/%E5%A6%82%E6%84%8F%E8%B5%84%E6%BA%90.js',
    repoPath: '影视/采集/如意资源.js',
    indexs: true,
    description: '电影 / 剧集 / 综艺 / 动漫 · 来源 Silent1566/OmniBox-Spider',
  },
  {
    id: 'renren-pro',
    name: '人人影视PRO',
    group: '内置 / 综合',
    fileName: 'renren-pro.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%BD%B1%E8%A7%86/%E9%87%87%E9%9B%86/%E4%BA%BA%E4%BA%BA%E5%BD%B1%E8%A7%86PRO.js',
    repoPath: '影视/采集/人人影视PRO.js',
    indexs: true,
    description: '综合影视库 · 电影 / 剧集 · 来源 Silent1566/OmniBox-Spider',
  },
];

export function getBuiltinScript(fileName: string): string {
  const key = fileName.replace(/\.js$/i, '');
  const script = BUILTIN_SCRIPTS[key];
  if (!script) throw new Error(`内置脚本缺失：${fileName}`);
  return script;
}
