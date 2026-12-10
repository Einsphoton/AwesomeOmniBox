/*
 * Aurora's clean-room implementation of the OmniBox JS SDK surface.
 *
 * Spider scripts do `require("omnibox_sdk")`; this module is injected through
 * NODE_PATH by the Aurora runtime. It only uses Node built-ins so it can also
 * be bundled into the Android engine.
 */
'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const SOURCE_ID = process.env.OMNI_SOURCE_ID || 'unknown';
const CACHE_DIR = process.env.OMNI_CACHE_DIR || path.join(process.cwd(), '.omni-cache');
const API_BASE = process.env.OMNI_API_BASE || '';
const API_TOKEN = process.env.OMNI_API_TOKEN || '';
const PROXY = process.env.OMNI_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '';

const origLog = console.log.bind(console);
const origInfo = console.info.bind(console);
const writeErr = (line) => {
  try {
    process.stderr.write(line + '\n');
  } catch (_) {
    /* ignore */
  }
};
// Spider `console.log` must never corrupt the JSON result on stdout.
console.log = (...args) => writeErr(args.map(fmt).join(' '));
console.info = console.log;
console.debug = console.log;
console.warn = (...args) => writeErr('[warn] ' + args.map(fmt).join(' '));
console.error = (...args) => writeErr('[error] ' + args.map(fmt).join(' '));

function fmt(value) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch (_) {
    return String(value);
  }
}

function logLine(level, message) {
  const text = typeof message === 'string' ? message : fmt(message);
  writeErr(`[omni:${level}] ${text}`);
}

async function request(url, options = {}) {
  const timeout = Number(options.timeout || options.timeoutMs || 20000);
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
  if (timer.unref) timer.unref();
  try {
    const fetchImpl = await getFetch();
    const response = await fetchImpl(url, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
      redirect: 'follow',
      signal: controller.signal,
    });
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const contentType = response.headers.get('content-type') || '';
    let text;
    if (options.responseType === 'arraybuffer' || options.responseType === 'buffer') {
      text = buffer;
    } else {
      text = decodeBody(buffer, contentType);
    }
    const headerObject = {};
    response.headers.forEach((value, key) => {
      headerObject[key] = value;
    });
    const result = {
      statusCode: response.status,
      status: response.status,
      headers: headerObject,
      body: text,
      data: text,
      url: response.url || url,
    };
    return result;
  } finally {
    clearTimeout(timer);
  }
}

let cachedFetch = null;
async function getFetch() {
  if (cachedFetch) return cachedFetch;
  if (PROXY) {
    try {
      const undici = require('undici');
      const dispatcher = new undici.ProxyAgent(PROXY);
      cachedFetch = (input, init) => undici.fetch(input, { ...init, dispatcher });
      return cachedFetch;
    } catch (error) {
      logLine('warn', `proxy agent unavailable, falling back to direct fetch: ${error.message}`);
    }
  }
  cachedFetch = globalThis.fetch;
  return cachedFetch;
}

function decodeBody(buffer, contentType) {
  const match = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType || '');
  const charset = (match && match[1]) || 'utf-8';
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch (_) {
    return buffer.toString('utf8');
  }
}

async function getEnv(name) {
  return process.env[name] || '';
}

function cacheFile(key) {
  const digest = crypto.createHash('sha1').update(String(key)).digest('hex');
  return path.join(CACHE_DIR, `${digest}.json`);
}

async function getCache(key) {
  try {
    const raw = await fsp.readFile(cacheFile(key), 'utf8');
    const entry = JSON.parse(raw);
    if (entry.expiresAt && entry.expiresAt < Date.now()) {
      await fsp.unlink(cacheFile(key)).catch(() => {});
      return null;
    }
    return entry.value ?? null;
  } catch (_) {
    return null;
  }
}

async function setCache(key, value, exSeconds = 0) {
  try {
    await fsp.mkdir(CACHE_DIR, { recursive: true });
    const entry = {
      value,
      expiresAt: exSeconds ? Date.now() + Number(exSeconds) * 1000 : 0,
      savedAt: new Date().toISOString(),
    };
    await fsp.writeFile(cacheFile(key), JSON.stringify(entry), 'utf8');
    return true;
  } catch (error) {
    logLine('warn', `setCache failed: ${error.message}`);
    return false;
  }
}

async function deleteCache(key) {
  try {
    await fsp.unlink(cacheFile(key));
    return 1;
  } catch (_) {
    return 0;
  }
}

function readState() {
  const file = process.env.OMNI_STATE_FILE;
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

async function getSourceFavoriteTags() {
  const state = readState();
  if (!state) return [];
  const tags = new Set();
  for (const item of state.favorites || []) {
    if (item.sourceId === SOURCE_ID && item.vod && item.vod.type_name) tags.add(item.vod.type_name);
  }
  return Array.from(tags);
}

async function getSourceCategoryData(categoryType = 'history', page = 1, pageSize = 20) {
  const state = readState();
  if (!state) return { list: [], total: 0, pageCount: 0 };
  const pageNumber = Math.max(1, Number(page) || 1);
  const size = Math.max(1, Math.min(100, Number(pageSize) || 20));
  let rows = [];
  if (categoryType === 'history') {
    rows = (state.history || []).filter((item) => item.sourceId === SOURCE_ID);
  } else if (categoryType === 'favorite') {
    rows = (state.favorites || [])
      .filter((item) => item.sourceId === SOURCE_ID)
      .map((item) => ({
        vod_id: item.vod?.vod_id,
        vod_name: item.vod?.vod_name,
        vod_pic: item.vod?.vod_pic,
        updatedAt: item.createdAt,
      }));
  } else if (categoryType === 'follow') {
    rows = (state.favorites || []).map((item) => ({
      vod_id: item.vod?.vod_id,
      vod_name: item.vod?.vod_name,
      vod_pic: item.vod?.vod_pic,
      updatedAt: item.createdAt,
    }));
  } else {
    rows = (state.favorites || [])
      .filter((item) => item.sourceId === SOURCE_ID)
      .filter((item) => {
        const tags = item.vod?.vod_tag || '';
        return String(tags).split(',').includes(categoryType);
      })
      .map((item) => item.vod);
  }
  const start = (pageNumber - 1) * size;
  return {
    list: rows.slice(start, start + size),
    total: rows.length,
    pageCount: Math.ceil(rows.length / size),
    page: pageNumber,
  };
}

/* ------------------------------------------------------------------ */
/* Drive stubs — enough for scripts to degrade gracefully.            */
/* Full pan-provider integration is intentionally pluggable.          */
/* ------------------------------------------------------------------ */

const PAN_PATTERNS = [
  [/pan\.quark\.cn/i, 'quark'],
  [/drive\.uc\.cn|fast\.uc\.cn/i, 'uc'],
  [/aliyundrive\.com|alipan\.com/i, 'aliyun'],
  [/115\.com|115cdn\.com/i, '115'],
  [/pan\.baidu\.com/i, 'baidu'],
  [/cloud\.189\.cn/i, 'tianyi'],
  [/pan\.xunlei\.com/i, 'xunlei'],
  [/caiyun\.139\.com/i, 'mobile'],
];

async function getDriveInfoByShareURL(shareURL) {
  const url = String(shareURL || '');
  for (const [pattern, type] of PAN_PATTERNS) {
    if (pattern.test(url)) {
      const names = {
        quark: '夸克网盘',
        uc: 'UC网盘',
        aliyun: '阿里云盘',
        '115': '115网盘',
        baidu: '百度网盘',
        tianyi: '天翼云盘',
        xunlei: '迅雷云盘',
        mobile: '移动云盘',
      };
      return { type, name: names[type] || type, shareURL: url };
    }
  }
  return { type: 'unknown', name: '未知网盘', shareURL: url };
}

async function getDriveShareInfo(shareURL) {
  const info = await getDriveInfoByShareURL(shareURL);
  return { ...info, token: '', shareId: '' };
}

async function getDriveFileList() {
  return { files: [], total: 0, has_more: false, unsupported: true };
}

async function getDriveVideoPlayInfo() {
  return { url: '', header: {}, danmaku: [] };
}

async function getDriveMetadata() {
  return null;
}

/* ------------------------------------------------------------------ */
/* Playback helpers                                                   */
/* ------------------------------------------------------------------ */

const MEDIA_RE = [
  /https?:\\?\/\\?\/[^"'\s\\]+?\.(?:m3u8|mp4|flv|mkv|mov)(?:\?[^"'\s\\]*)?/i,
  /["'](https?:\/\/[^"']+?\.(?:m3u8|mp4)[^"']*)["']/i,
];

async function sniffVideo(url, headers = {}) {
  const response = await request(url, { headers, timeout: 15000 });
  const body = typeof response.body === 'string' ? response.body : '';
  for (const pattern of MEDIA_RE) {
    const match = pattern.exec(body);
    if (match) {
      const found = (match[0] || match[1] || '').replace(/\\\//g, '/').replace(/^["']|["']$/g, '');
      return { url: found, header: headers, headers };
    }
  }
  return { url: '', header: headers, headers };
}

async function getVideoMediaInfo() {
  return null;
}

async function getDanmakuByFileName() {
  return [];
}

async function processScraping() {
  return null;
}

async function getScrapeMetadata() {
  return null;
}

async function getAnalyzeSites() {
  return [];
}

async function addPlayHistory() {
  return true;
}

async function listMediaItems() {
  return { list: [], total: 0 };
}

async function upsertMediaItems() {
  return true;
}

async function getMediaItem() {
  return null;
}

async function updateFavoriteEpisode() {
  return true;
}

async function checkRapidTransfer() {
  return null;
}

async function rapidTransferPlay() {
  return null;
}

async function postInternal(endpoint, payload) {
  if (!API_BASE) return null;
  try {
    const response = await request(`${API_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-aurora-token': API_TOKEN },
      body: JSON.stringify(payload),
      timeout: 5000,
    });
    return JSON.parse(response.body || 'null');
  } catch (_) {
    return null;
  }
}

const OmniBox = {
  request,
  log: async (level, message) => logLine(level || 'info', message),
  getEnv,
  getCache,
  setCache,
  deleteCache,
  getSourceFavoriteTags,
  getSourceCategoryData,
  getDriveInfoByShareURL,
  getDriveShareInfo,
  getDriveFileList,
  getDriveVideoPlayInfo,
  getDriveMetadata,
  sniffVideo,
  getVideoMediaInfo,
  getDanmakuByFileName,
  processScraping,
  getScrapeMetadata,
  getAnalyzeSites,
  addPlayHistory: async (data) => {
    await postInternal('/api/internal/history', data);
    return true;
  },
  listMediaItems,
  upsertMediaItems,
  getMediaItem,
  updateFavoriteEpisode,
  checkRapidTransfer,
  rapidTransferPlay,
  __sourceId: SOURCE_ID,
};

module.exports = OmniBox;
module.exports.default = OmniBox;
