/**
 * 中转层：把远端播放地址（m3u8 / mp4 / 分片）包装成本服务上的一个链接，
 * 浏览器和电视都只访问本服务，由本服务带着 UA / Referer 去源站取。
 *
 * 为什么还要保留中转（默认是直连，见 source-probe.mjs / cast-plan.mjs）：
 *   1. 电视没有防盗链需要的 Referer / UA，直连 403，只能由服务端代取；
 *   2. 分片地址单独签名、或地址是本机回环时，源站/网络层面根本直连不通；
 *   3. 这些情况不该让用户看到「投屏失败」，退到中转照样能看。
 *
 * 链接形如 /r/<token>/<hint>，token 里带着源地址与请求头，用 HMAC 签名，无需落库，
 * 服务重启后旧链接依然有效（只要密钥不变）。
 */
import { Readable } from 'node:stream';
import { log as rootLog } from './log.mjs';
import {
  b64urlDecode,
  b64urlEncode,
  hmac,
  isPlaylistBody,
  isPlaylistUrl,
  pathHint,
  randomId,
  sanitizeForwardHeaders,
} from './util.mjs';

/** 会被忽略的响应头（由 Node 自己生成或已失效） */
const SKIP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'set-cookie',
  'access-control-allow-origin',
  'access-control-allow-headers',
  'access-control-allow-methods',
]);

/** 允许嗅探是否为 m3u8 的最大体积 */
const SNIFF_LIMIT = 512 * 1024;

function resolveRelative(uri, base) {
  try {
    return new URL(uri, base).toString();
  } catch {
    return uri;
  }
}

export class Relay {
  constructor({ secret, ttl = 12 * 3600, userAgent, referer, log = rootLog }) {
    this.secret = secret || randomId(16);
    this.ttl = ttl;
    this.userAgent = userAgent;
    this.referer = referer;
    this.log = log.child('[relay]');
    this.inflight = 0;
  }

  /** 生成 token */
  tokenFor(url, headers = {}) {
    const payload = {
      u: url,
      h: sanitizeForwardHeaders(headers),
      e: Math.floor(Date.now() / 1000) + this.ttl,
    };
    const body = b64urlEncode(JSON.stringify(payload));
    return `${body}.${hmac(this.secret, body)}`;
  }

  /** 解析 token，失败返回 null */
  resolve(token) {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const idx = token.lastIndexOf('.');
    const body = token.slice(0, idx);
    const sig = token.slice(idx + 1);
    const expect = hmac(this.secret, body);
    if (sig.length !== expect.length) return null;
    let diff = 0;
    for (let i = 0; i < expect.length; i += 1) diff |= expect.charCodeAt(i) ^ sig.charCodeAt(i);
    if (diff !== 0) return null;
    try {
      const payload = JSON.parse(b64urlDecode(body));
      if (!payload || typeof payload.u !== 'string') return null;
      if (payload.e && payload.e < Math.floor(Date.now() / 1000)) return null;
      return { url: payload.u, headers: sanitizeForwardHeaders(payload.h) };
    } catch {
      return null;
    }
  }

  /**
   * 把一个源地址包装成对外可访问的链接。
   * @param {string} base 例如 http://192.168.1.10:7024
   */
  urlFor(base, url, headers = {}) {
    const token = this.tokenFor(url, headers);
    return `${base}/r/${token}/${encodeURIComponent(pathHint(url))}`;
  }

  /** 为源请求准备 Header */
  buildHeaders(targetUrl, extra = {}) {
    const headers = {
      'user-agent': this.userAgent,
      accept: '*/*',
      // 不让源站压缩，保证透传 content-length 时长度一致（电视对分块 MP4 不友好）
      'accept-encoding': 'identity',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      ...extra,
    };
    if (!headers.referer) {
      let origin = '';
      try {
        origin = new URL(targetUrl).origin;
      } catch {}
      headers.referer = this.referer || (origin ? `${origin}/` : undefined);
      if (!headers.referer) delete headers.referer;
    }
    return headers;
  }

  /** 用源站 URL + 头去拉取，返回 Response */
  async fetchUpstream(targetUrl, extraHeaders = {}, { range, method = 'GET', timeout = 25000 } = {}) {
    const headers = this.buildHeaders(targetUrl, extraHeaders);
    if (range) headers.range = range;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      return await fetch(targetUrl, { method, headers, redirect: 'follow', signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 处理 /r/<token>/<hint> 请求。
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string} token
   * @param {string} publicBase 本次请求对外可达的 base
   */
  async handle(req, res, token, publicBase) {
    const entry = this.resolve(token);
    if (!entry) {
      res.writeHead(410, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('投屏链接已失效，请在网页上重新投屏。');
      return;
    }

    this.inflight += 1;
    const startedAt = Date.now();
    try {
      const upstream = await this.fetchUpstream(entry.url, entry.headers, {
        range: req.headers.range,
        method: req.method === 'HEAD' ? 'GET' : req.method,
      });

      if (!upstream.ok && upstream.status !== 206) {
        this.log.warn('上游返回异常', upstream.status, String(entry.url).slice(0, 140));
        res.writeHead(upstream.status === 404 ? 404 : 502, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(`源站返回 ${upstream.status}`);
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      const declaredPlaylist = isPlaylistUrl(entry.url, contentType);
      // 源站可能 302 到另一个目录，m3u8 里的相对路径要以最终地址为基准
      const playlistUrl = upstream.url || entry.url;

      if (declaredPlaylist) {
        const text = await upstream.text();
        this.#servePlaylist(req, res, text, { ...entry, url: playlistUrl }, publicBase, contentType);
        return;
      }

      // 扩展名和 content-type 都看不出来时，小体积响应嗅探一下
      const len = Number(upstream.headers.get('content-length') || 0);
      const sniffable = !req.headers.range && len > 0 && len <= SNIFF_LIMIT;
      if (sniffable) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        const text = buf.toString('utf8');
        if (isPlaylistBody(text)) {
          this.#servePlaylist(req, res, text, { ...entry, url: playlistUrl }, publicBase, contentType);
          return;
        }
        this.#pipeBuffer(req, res, upstream, buf);
        return;
      }

      this.#pipeStream(req, res, upstream, entry, startedAt);
    } catch (err) {
      const reason = err?.name === 'AbortError' ? '超时' : err?.message;
      this.log.warn('中转失败', reason, String(entry?.url || '').slice(0, 140));
      if (!res.headersSent) {
        res.writeHead(504, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('拉取源站超时或失败');
      } else {
        res.destroy();
      }
    } finally {
      this.inflight -= 1;
    }
  }

  #servePlaylist(req, res, text, entry, publicBase, contentType) {
    if (!isPlaylistBody(text)) {
      // 声称是 m3u8 但内容不是，原样透传
      const body = Buffer.from(text, 'utf8');
      res.writeHead(200, {
        'content-type': contentType || 'application/octet-stream',
        'content-length': body.length,
        'access-control-allow-origin': '*',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    const rewritten = this.rewritePlaylist(text, entry.url, publicBase, entry.headers);
    const body = Buffer.from(rewritten, 'utf8');
    this.log.debug('重写播放列表', String(entry.url).slice(0, 120), `${body.length}B`);
    res.writeHead(200, {
      'content-type': 'application/vnd.apple.mpegurl',
      'content-length': body.length,
      'cache-control': 'no-cache',
      'access-control-allow-origin': '*',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  #pipeBuffer(req, res, upstream, buf) {
    const headers = this.#passThroughHeaders(upstream);
    headers['content-length'] = buf.length;
    res.writeHead(upstream.status, headers);
    res.end(req.method === 'HEAD' ? undefined : buf);
  }

  #pipeStream(req, res, upstream, entry, startedAt) {
    const headers = this.#passThroughHeaders(upstream);
    res.writeHead(upstream.status, headers);

    if (req.method === 'HEAD' || !upstream.body) {
      res.end();
      return;
    }
    const stream = Readable.fromWeb(upstream.body);
    stream.on('error', (err) => {
      this.log.debug('透传中断', err?.message);
      res.destroy();
    });
    req.on('close', () => stream.destroy());
    stream.pipe(res);
    res.on('finish', () => {
      this.log.debug('透传完成', upstream.status, `${Date.now() - startedAt}ms`, String(entry.url).slice(0, 120));
    });
  }

  #passThroughHeaders(upstream) {
    const headers = {};
    for (const [key, value] of upstream.headers.entries()) {
      if (SKIP_RESPONSE_HEADERS.has(key.toLowerCase())) continue;
      headers[key] = value;
    }
    // 源站如果仍然压缩，content-length 是压缩后的长度，不能透传
    if (upstream.headers.get('content-encoding')) delete headers['content-length'];
    headers['access-control-allow-origin'] = '*';
    headers['cache-control'] = headers['cache-control'] || 'public, max-age=60';
    return headers;
  }

  /** 重写 m3u8：所有子资源换成中转地址 */
  rewritePlaylist(text, playlistUrl, publicBase, headers) {
    const urlFor = (u) => this.urlFor(publicBase, u, headers);
    const lines = text.split(/\r?\n/);
    const out = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        out.push(raw);
        continue;
      }
      if (line.startsWith('#')) {
        // #EXT-X-KEY / #EXT-X-MAP / #EXT-X-MEDIA / #EXT-X-I-FRAME-STREAM-INF 等
        if (line.startsWith('#EXT') && line.includes('URI="')) {
          out.push(
            line.replace(/URI="([^"]*)"/g, (_m, uri) => {
              if (!uri) return 'URI=""';
              return `URI="${urlFor(resolveRelative(uri, playlistUrl))}"`;
            }),
          );
        } else {
          out.push(raw);
        }
        continue;
      }
      out.push(urlFor(resolveRelative(line, playlistUrl)));
    }
    return out.join('\n');
  }
}

export default Relay;
