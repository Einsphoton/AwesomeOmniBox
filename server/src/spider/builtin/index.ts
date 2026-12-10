import { BUILTIN_SCRIPTS } from './generated';

export interface BuiltinSourceDefinition {
  id: string;
  name: string;
  group: string;
  fileName: string;
  scriptUrl: string;
  repoPath: string;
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
    id: 'rebang',
    name: '热播',
    group: '内置 / 综合',
    fileName: 'rebang.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%BD%B1%E8%A7%86/%E9%87%87%E9%9B%86/%E7%83%AD%E6%92%AD.js',
    repoPath: '影视/采集/热播.js',
    indexs: true,
    description: '内置综合源 · 电影/电视剧/综艺/动漫 · 来源 Silent1566/OmniBox-Spider',
  },
  {
    id: 'jinpai',
    name: '金牌',
    group: '内置 / 综合',
    fileName: 'jinpai.js',
    scriptUrl:
      'https://raw.githubusercontent.com/Silent1566/OmniBox-Spider/main/%E5%BD%B1%E8%A7%86/%E9%87%87%E9%9B%86/%E9%87%91%E7%89%8C.js',
    repoPath: '影视/采集/金牌.js',
    indexs: true,
    description: '内置综合源 · 电影/剧集/综艺/动漫/体育 · 来源 Silent1566/OmniBox-Spider',
  },
];

export function getBuiltinScript(fileName: string): string {
  const key = fileName.replace(/\.js$/i, '');
  const script = BUILTIN_SCRIPTS[key];
  if (!script) throw new Error(`内置脚本缺失：${fileName}`);
  return script;
}
