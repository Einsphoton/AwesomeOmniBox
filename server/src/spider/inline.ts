import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import * as cheerio from 'cheerio';
import axios from 'axios';
import CryptoJS from 'crypto-js';
import iconv from 'iconv-lite';
import qs from 'qs';
import dayjs from 'dayjs';
import type { StoredSource } from '../types';
import { paths } from '../env';
import type { RunContext, RunOutcome } from './runner';

const nativeRequire = createRequire(path.join(process.cwd(), '__aurora_require__.js'));

const PAN_PATTERNS: Array<[RegExp, string, string]> = [
  [/pan\.quark\.cn/i, 'quark', '夸克网盘'],
  [/drive\.uc\.cn|fast\.uc\.cn/i, 'uc', 'UC网盘'],
  [/aliyundrive\.com|alipan\.com/i, 'aliyun', '阿里云盘'],
  [/115\.com|115cdn\.com/i, '115', '115网盘'],
  [/pan\.baidu\.com/i, 'baidu', '百度网盘'],
  [/cloud\.189\.cn/i, 'tianyi', '天翼云盘'],
  [/pan\.xunlei\.com/i, 'xunlei', '迅雷云盘'],
  [/caiyun\.139\.com/i, 'mobile', '移动云盘'],
];

function decodeBody(buffer: Buffer, contentType: string): string {
  const match = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType || '');
  const charset = match?.[1] || 'utf-8';
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return buffer.toString('utf8');
  }
}

function createInlineSdk(source: StoredSource, logs: string[]) {
  const cacheDir = paths.cacheDir;
  const log = async (level: string, message: unknown) => {
    logs.push(`[omni:${level}] ${typeof message === 'string' ? message : JSON.stringify(message)}`);
  };

  const cacheFile = (key: string) =>
    path.join(cacheDir, `${crypto.createHash('sha1').update(String(key)).digest('hex')}.json`);

  const request = async (url: string, options: any = {}) => {
    const timeout = Number(options.timeout || 20000);
    const method = String(options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };
    let body = options.body !== undefined ? options.body : options.data;
    if (body && typeof body === 'object' && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) {
      if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) {
        headers['Content-Type'] = 'application/json';
      }
      body = JSON.stringify(body);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`request timeout after ${timeout}ms`)), timeout);
    try {
      const response = await fetch(url, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : body,
        redirect: 'follow',
        signal: controller.signal,
      });
      const buffer = Buffer.from(await response.arrayBuffer());
      const text =
        options.responseType === 'arraybuffer' || options.responseType === 'buffer'
          ? buffer
          : decodeBody(buffer, response.headers.get('content-type') || '');
      const headerObject: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headerObject[key] = value;
      });
      return {
        statusCode: response.status,
        status: response.status,
        headers: headerObject,
        body: text,
        data: text,
        url: response.url || url,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const getCache = async (key: string) => {
    try {
      const entry = JSON.parse(await fsp.readFile(cacheFile(key), 'utf8'));
      if (entry.expiresAt && entry.expiresAt < Date.now()) return null;
      return entry.value ?? null;
    } catch {
      return null;
    }
  };

  const setCache = async (key: string, value: unknown, exSeconds = 0) => {
    await fsp.mkdir(cacheDir, { recursive: true });
    await fsp.writeFile(
      cacheFile(key),
      JSON.stringify({
        value,
        expiresAt: exSeconds ? Date.now() + Number(exSeconds) * 1000 : 0,
      }),
      'utf8',
    );
    return true;
  };

  const deleteCache = async (key: string) => {
    try {
      await fsp.unlink(cacheFile(key));
      return 1;
    } catch {
      return 0;
    }
  };

  const readState = () => {
    try {
      return JSON.parse(fs.readFileSync(paths.stateFile, 'utf8'));
    } catch {
      return null;
    }
  };

  return {
    request,
    log,
    getEnv: async (name: string) => source.env[name] || process.env[name] || '',
    getCache,
    setCache,
    deleteCache,
    getSourceFavoriteTags: async () => {
      const state = readState();
      const tags = new Set<string>();
      for (const item of state?.favorites || []) {
        if (item.sourceId === source.id && item.vod?.type_name) tags.add(item.vod.type_name);
      }
      return Array.from(tags);
    },
    getSourceCategoryData: async (categoryType = 'history', page = 1, pageSize = 20) => {
      const state = readState();
      const rows = (state?.history || []).filter((item: any) => item.sourceId === source.id);
      const size = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const start = (Math.max(1, Number(page) || 1) - 1) * size;
      return {
        list: categoryType === 'history' ? rows.slice(start, start + size) : [],
        total: categoryType === 'history' ? rows.length : 0,
        pageCount: Math.ceil(rows.length / size),
      };
    },
    getDriveInfoByShareURL: async (shareURL: string) => {
      for (const [pattern, type, name] of PAN_PATTERNS) {
        if (pattern.test(String(shareURL || ''))) return { type, name, shareURL };
      }
      return { type: 'unknown', name: '未知网盘', shareURL };
    },
    getDriveShareInfo: async (shareURL: string) => ({
      type: 'unknown',
      name: '未知网盘',
      shareURL,
      token: '',
    }),
    getDriveFileList: async () => ({ files: [], total: 0, has_more: false, unsupported: true }),
    getDriveVideoPlayInfo: async () => ({ url: '', header: {}, danmaku: [] }),
    getDriveMetadata: async () => null,
    sniffVideo: async (url: string, headers: Record<string, string> = {}) => {
      const response = await request(url, { headers, timeout: 15000 });
      const body = typeof response.body === 'string' ? response.body : '';
      const patterns = [
        /https?:\\?\/\\?\/[^"'\s\\]+?\.(?:m3u8|mp4|flv|mkv|mov)(?:\?[^"'\s\\]*)?/i,
        /["'](https?:\/\/[^"']+?\.(?:m3u8|mp4)[^"']*)["']/i,
      ];
      for (const pattern of patterns) {
        const match = pattern.exec(body);
        if (match) {
          const found = (match[0] || match[1] || '').replace(/\\\//g, '/').replace(/^["']|["']$/g, '');
          return { url: found, header: headers, headers };
        }
      }
      return { url: '', header: headers, headers };
    },
    getVideoMediaInfo: async () => null,
    getDanmakuByFileName: async () => [],
    processScraping: async () => null,
    getScrapeMetadata: async () => null,
    getAnalyzeSites: async () => [],
    addPlayHistory: async () => true,
    listMediaItems: async () => ({ list: [], total: 0 }),
    upsertMediaItems: async () => true,
    getMediaItem: async () => null,
    updateFavoriteEpisode: async () => true,
    checkRapidTransfer: async () => null,
    rapidTransferPlay: async () => null,
    __sourceId: source.id,
  };
}

export async function runInlineSpider<T>(
  source: StoredSource,
  method: string,
  params: unknown,
  context: RunContext,
  timeoutMs: number,
): Promise<RunOutcome<T>> {
  const started = Date.now();
  const logs: string[] = [];
  let code: string;
  try {
    code = await fsp.readFile(source.scriptPath, 'utf8');
  } catch (error) {
    return {
      ok: false,
      error: { code: 'script_missing', message: `读取脚本失败：${(error as Error).message}` },
      logs,
      elapsedMs: Date.now() - started,
    };
  }

  const sdk = createInlineSdk(source, logs);
  let registered: any = null;

  const sandboxRequire = (name: string) => {
    if (name === 'omnibox_sdk') return sdk;
    if (name === 'spider_runner') {
      return {
        run(handlers: any) {
          registered = handlers;
        },
      };
    }
    if (name === 'cheerio') return cheerio;
    if (name === 'axios') return axios;
    if (name === 'crypto-js') return CryptoJS;
    if (name === 'iconv-lite') return iconv;
    if (name === 'qs') return qs;
    if (name === 'dayjs') return dayjs;
    if (name.startsWith('.') || name.startsWith('/')) {
      return createRequire(source.scriptPath)(name);
    }
    return nativeRequire(name);
  };

  const sandboxProcess = {
    env: { ...process.env, ...source.env },
    cwd: () => path.dirname(source.scriptPath),
    platform: process.platform,
    arch: process.arch,
    version: process.version,
    versions: process.versions,
    nextTick: process.nextTick.bind(process),
    hrtime: process.hrtime.bind(process),
    uptime: process.uptime.bind(process),
    memoryUsage: process.memoryUsage.bind(process),
    exit: () => undefined,
    on: () => undefined,
    once: () => undefined,
  };

  const sandbox: Record<string, any> = {
    console: {
      log: (...args: unknown[]) => logs.push(args.map(stringify).join(' ')),
      info: (...args: unknown[]) => logs.push(args.map(stringify).join(' ')),
      warn: (...args: unknown[]) => logs.push(`[warn] ${args.map(stringify).join(' ')}`),
      error: (...args: unknown[]) => logs.push(`[error] ${args.map(stringify).join(' ')}`),
      debug: (...args: unknown[]) => logs.push(args.map(stringify).join(' ')),
    },
    process: sandboxProcess,
    Buffer,
    URL,
    URLSearchParams,
    TextDecoder,
    TextEncoder,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch,
    AbortController,
    __filename: source.scriptPath,
    __dirname: path.dirname(source.scriptPath),
  };
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.module = { exports: {} };
  sandbox.exports = sandbox.module.exports;
  sandbox.require = sandboxRequire;

  const vmContext = vm.createContext(sandbox, {
    name: `aurora:${source.id}`,
  });

  try {
    const wrapped = `(function (require, module, exports, __filename, __dirname, process, console) {\n${code}\n})`;
    const factory = vm.runInContext(wrapped, vmContext, {
      filename: source.scriptPath,
      timeout: 12000,
      displayErrors: true,
    });
    factory(
      sandboxRequire,
      sandbox.module,
      sandbox.module.exports,
      source.scriptPath,
      path.dirname(source.scriptPath),
      sandboxProcess,
      sandbox.console,
    );
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'script_init_failed',
        message: `脚本初始化失败：${(error as Error).message}`,
        stack: (error as Error).stack,
      },
      logs: logs.slice(-120),
      elapsedMs: Date.now() - started,
    };
  }

  const handlers = registered || sandbox.module.exports;
  const handler = handlers?.[method] || handlers?.default?.[method];
  if (typeof handler !== 'function') {
    return {
      ok: false,
      error: { code: 'method_not_supported', message: `脚本未实现 ${method} 方法` },
      logs: logs.slice(-120),
      elapsedMs: Date.now() - started,
    };
  }

  let timer: NodeJS.Timeout | null = null;
  try {
    const result = await Promise.race([
      Promise.resolve(
        handler(params ?? {}, {
          ...context,
          from: context.from || 'web',
          sourceId: source.id,
        }),
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Object.assign(new Error(`脚本执行超过 ${timeoutMs}ms`), { code: 'timeout' })),
          timeoutMs,
        );
      }),
    ]);
    return {
      ok: true,
      data: result as T,
      logs: logs.slice(-120),
      elapsedMs: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: (error as any)?.code || 'spider_error',
        message: (error as Error).message || String(error),
        stack: (error as Error).stack,
      },
      logs: logs.slice(-120),
      elapsedMs: Date.now() - started,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function stringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
