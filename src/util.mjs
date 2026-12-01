import crypto from 'node:crypto';

export const b64urlEncode = (input) =>
  Buffer.from(typeof input === 'string' ? input : JSON.stringify(input), 'utf8').toString('base64url');

export const b64urlDecode = (str) => Buffer.from(str, 'base64url').toString('utf8');

export function hmac(secret, data, len = 32) {
  return crypto.createHmac('sha256', secret).update(data).digest('hex').slice(0, len);
}

export function randomId(bytes = 8) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 从 URL 里取一个像文件名的尾巴，方便部分电视识别扩展名 */
export function pathHint(url) {
  try {
    const u = new URL(url);
    const base = u.pathname.split('/').filter(Boolean).pop() || '';
    return base.replace(/[^\w.\-]/g, '').slice(0, 80) || 'media';
  } catch {
    return 'media';
  }
}

export function isPlaylistUrl(url, contentType = '') {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('mpegurl') || ct.includes('m3u')) return true;
  try {
    return /\.m3u8?(\?|#|$)/i.test(new URL(url).pathname + (new URL(url).search || ''));
  } catch {
    return /\.m3u8?(\?|#|$)/i.test(String(url));
  }
}

export function isPlaylistBody(text) {
  return typeof text === 'string' && text.trimStart().startsWith('#EXTM3U');
}

export function parseM3u8Attributes(line) {
  const out = {};
  const body = line.slice(line.indexOf(':') + 1);
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let m;
  while ((m = re.exec(body))) {
    let v = m[2];
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export async function readJsonBody(req, limit = 1 << 20) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('request body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('invalid JSON body');
  }
}

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** 归一化 Header 名，过滤掉不该转发的 */
const DROP_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'upgrade',
  'keep-alive',
  'transfer-encoding',
]);

export function sanitizeForwardHeaders(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [rawKey, rawValue] of Object.entries(input)) {
    const key = String(rawKey).trim().toLowerCase();
    if (!key || DROP_HEADERS.has(key)) continue;
    if (typeof rawValue !== 'string' && typeof rawValue !== 'number') continue;
    const value = String(rawValue).replace(/[\r\n]+/g, ' ').trim();
    if (!value || value.length > 2048) continue;
    out[key] = value;
  }
  return out;
}
