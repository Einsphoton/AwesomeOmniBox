/**
 * 直连探测：判断「电视能不能自己从源站下载」。
 *
 * 投屏有两条完全不同的链路：
 *
 *   直连（source）：电视直接 GET 源站地址，流量走 源站 -> 电视，服务端只发一条指令。
 *                  速度就是电视带宽的上限，服务端不吃带宽，也不成为瓶颈。
 *   中转（relay） ：电视 GET 投屏服务，投屏服务再 GET 源站。多一跳，而且服务端带宽、
 *                  CPU、NAT 全都会变成上限——能直连就不该走这条路。
 *
 * 但直连不是永远可行：
 *   - 源站防盗链（Referer / Cookie / 特定 UA），电视发不出这些头，直连 403；
 *   - m3u8 的分片地址单独签名，播放列表能取、分片取不到；
 *   - 地址是 127.0.0.1 / localhost，只有本机/容器自己才解析得到。
 *
 * 所以投屏前用「电视的身份」试一次：不带任何业务头、用电视常见 UA、只取几 KB。
 * 能过就直连，过不了再退中转，并如实告诉用户原因。
 */
import { isPlaylistBody, isPlaylistUrl, sanitizeForwardHeaders } from './util.mjs';
import { log as rootLog } from './log.mjs';

/** 探测时最多读多少字节（m3u8 一般几 KB，这里给足余量） */
const MAX_SNIFF = 64 * 1024;
/** 只值得重试的头：电视发不出去，但中转可以补上 */
const RETRY_HEADERS = ['referer', 'origin', 'user-agent', 'cookie'];
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

/** 地址是不是只有本机/容器自己能访问 */
export function isLoopbackUrl(url) {
  try {
    const host = new URL(String(url)).hostname.toLowerCase();
    return LOOPBACK_HOSTS.has(host) || host.endsWith('.localhost');
  } catch {
    return false;
  }
}

/** 从播放列表里取第一个子资源（变体 m3u8 / 分片），用于二次探测 */
export function firstMediaUri(playlist, baseUrl) {
  for (const raw of String(playlist || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    try {
      return new URL(line, baseUrl).toString();
    } catch {
      return line;
    }
  }
  return '';
}

/** 只保留重试时有意义的头 */
export function pickRetryHeaders(headers) {
  const clean = sanitizeForwardHeaders(headers);
  const out = {};
  for (const key of RETRY_HEADERS) if (clean[key]) out[key] = clean[key];
  return out;
}

function isPlaylistContentType(contentType) {
  return /mpegurl|m3u/i.test(String(contentType || ''));
}

/** 读一小段就断开，避免把整部电影拖下来 */
async function readSome(body, limit = MAX_SNIFF) {
  const reader = body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || !value.length) continue;
      chunks.push(Buffer.from(value));
      size += value.length;
    }
  } catch {
    /* 读超时/中断都无所谓，拿到多少算多少 */
  } finally {
    reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).subarray(0, limit).toString('utf8');
}

export class SourceProbe {
  constructor({ config, log = rootLog }) {
    this.config = config;
    this.log = log.child('[probe]');
    /** @type {Map<string, {at:number, value:object}>} */
    this.cache = new Map();
  }

  /**
   * 探测一个源地址能否被电视直连。
   *
   * @param {string} url 源站播放地址
   * @param {{headers?: object, timeout?: number}} opts
   * @returns {Promise<{url:string, finalUrl:string, status:number, contentType:string, hls:boolean,
   *   directOk:boolean, needHeaders:boolean, reason:string}>}
   */
  async inspect(url, { headers = {}, timeout } = {}) {
    const key = String(url);
    // 允许用 0 显式关掉缓存（联调/测试），未配置时才用默认值
    const configured = this.config.probeCache;
    const ttl = configured === undefined ? 120_000 : Math.max(0, Number(configured) || 0);
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;

    const value = await this.#inspect(key, headers, Number(timeout) || Number(this.config.probeTimeout) || 4500);
    this.cache.set(key, { at: Date.now(), value });
    if (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value);
    this.log.debug(
      value.directOk ? '可直连' : '不可直连',
      value.status ? `HTTP ${value.status}` : '',
      value.reason,
      key.slice(0, 120),
    );
    return value;
  }

  async #inspect(url, headers, timeout) {
    const hlsHint = isPlaylistUrl(url);
    if (this.config.probeLoopback !== false && isLoopbackUrl(url)) {
      return {
        url,
        finalUrl: url,
        status: 0,
        contentType: '',
        hls: hlsHint,
        directOk: false,
        needHeaders: false,
        reason: '地址指向本机回环（127.0.0.1/localhost），电视访问不到',
      };
    }

    const direct = await this.#fetch(url, {}, timeout, { readBody: true });
    if (direct.error === 'timeout') {
      return {
        url,
        finalUrl: direct.finalUrl || url,
        status: 0,
        contentType: '',
        hls: hlsHint,
        directOk: false,
        needHeaders: false,
        reason: '源站响应超时',
      };
    }

    const hls = isPlaylistUrl(direct.finalUrl || url) || isPlaylistContentType(direct.contentType) || isPlaylistBody(direct.body);
    const base = {
      url,
      finalUrl: direct.finalUrl || url,
      status: direct.status,
      contentType: direct.contentType || '',
      hls,
      directOk: false,
      needHeaders: false,
      reason: '',
    };

    if (direct.ok) {
      // 播放列表能取不代表分片能取：分片常常单独签名。
      if (hls) {
        const child = firstMediaUri(direct.body, base.finalUrl);
        if (child) {
          const nested = await this.#fetch(child, {}, Math.min(timeout, 3000), { readBody: false });
          if (!nested.ok) {
            return {
              ...base,
              reason: `分片地址需要鉴权或已失效（HTTP ${nested.status || '超时'}）`,
            };
          }
        }
      }
      return { ...base, directOk: true, reason: '源站可匿名访问，电视可直连' };
    }

    // 直连被拒：看看是不是只差 Referer / UA —— 那就是中转能救、直连救不了的场景
    if ([401, 403, 406, 412].includes(Number(direct.status))) {
      const retryHeaders = pickRetryHeaders(headers);
      if (Object.keys(retryHeaders).length) {
        const retried = await this.#fetch(url, retryHeaders, timeout, { readBody: false });
        if (retried.ok) {
          return {
            ...base,
            status: retried.status,
            contentType: retried.contentType || base.contentType,
            needHeaders: true,
            reason: `源站要求防盗链头（直连 HTTP ${direct.status}），走中转可以放`,
          };
        }
      }
    }

    return {
      ...base,
      reason: direct.status ? `源站返回 HTTP ${direct.status}` : '源站不可访问',
    };
  }

  async #fetch(url, extraHeaders = {}, timeout = 4500, { readBody = false } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          // 用电视的口味问一次：很多源站对 PC UA 和 TV UA 返回不一样
          'user-agent': this.config.tvUserAgent,
          accept: '*/*',
          'accept-encoding': 'identity',
          range: `bytes=0-${MAX_SNIFF - 1}`,
          ...extraHeaders,
        },
        redirect: 'follow',
        signal: controller.signal,
      });

      let body = '';
      if (readBody && res.body) body = await readSome(res.body);
      else if (res.body) await res.body.cancel().catch(() => {});

      return {
        ok: res.ok,
        status: res.status,
        contentType: res.headers.get('content-type') || '',
        finalUrl: res.url || url,
        body,
      };
    } catch (err) {
      const aborted = err?.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        contentType: '',
        finalUrl: url,
        body: '',
        error: aborted ? 'timeout' : err?.message || 'fetch failed',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export default SourceProbe;
