import type { Context } from 'hono';
import { httpFetch } from '../http';

const FORWARD_REQUEST_HEADERS = [
  'user-agent',
  'referer',
  'origin',
  'accept',
  'accept-language',
  'range',
  'cookie',
  'authorization',
];

export function encodeHeaders(headers: Record<string, string> | undefined): string {
  if (!headers || Object.keys(headers).length === 0) return '';
  return Buffer.from(JSON.stringify(headers), 'utf8').toString('base64url');
}

export function decodeHeaders(value: string | undefined): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed)
        .filter(([, headerValue]) => typeof headerValue === 'string')
        .map(([key, headerValue]) => [key, headerValue as string]),
    );
  } catch {
    return {};
  }
}

function proxyUrl(origin: string, target: string, headers: Record<string, string>): string {
  const params = new URLSearchParams({ url: target });
  const encoded = encodeHeaders(headers);
  if (encoded) params.set('h', encoded);
  return `${origin}/api/proxy?${params.toString()}`;
}

function rewritePlaylist(text: string, baseUrl: string, origin: string, headers: Record<string, string>): string {
  const rewrite = (value: string): string => {
    try {
      return proxyUrl(origin, new URL(value, baseUrl).toString(), headers);
    } catch {
      return value;
    }
  };
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (!line.trim()) return line;
      if (line.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${rewrite(uri)}"`);
      }
      return rewrite(line.trim());
    })
    .join('\n');
}

function passthroughHeaders(upstream: Response): Headers {
  const headers = new Headers();
  for (const key of [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'last-modified',
    'etag',
    'cache-control',
    'expires',
  ]) {
    const value = upstream.headers.get(key);
    if (value) headers.set(key, value);
  }
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  return headers;
}

export async function handleProxy(c: Context): Promise<Response> {
  const target = c.req.query('url');
  if (!target || !/^https?:\/\//i.test(target)) {
    return c.json({ ok: false, error: { code: 'bad_url', message: '缺少合法的 url 参数' } }, 400);
  }
  const customHeaders = decodeHeaders(c.req.query('h'));
  const headers: Record<string, string> = { ...customHeaders };
  for (const key of FORWARD_REQUEST_HEADERS) {
    const value = c.req.header(key);
    if (value && !headers[key] && !Object.keys(headers).some((item) => item.toLowerCase() === key)) {
      headers[key] = value;
    }
  }
  if (!Object.keys(headers).some((key) => key.toLowerCase() === 'user-agent')) {
    headers['User-Agent'] =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
  }

  const range = c.req.header('range');
  const origin = new URL(c.req.url).origin;

  let upstream: Response;
  try {
    upstream = await httpFetch(target, {
      headers: headers as any,
      redirect: 'follow',
      timeoutMs: 30_000,
    } as any);
  } catch (error) {
    return c.json(
      { ok: false, error: { code: 'upstream_failed', message: `拉取上游失败：${(error as Error).message}` } },
      502,
    );
  }

  if (!upstream.ok && upstream.status !== 206) {
    return new Response(upstream.body, {
      status: upstream.status,
      headers: passthroughHeaders(upstream),
    });
  }

  const contentType = upstream.headers.get('content-type') || '';
  const pathname = (() => {
    try {
      return new URL(target).pathname.toLowerCase();
    } catch {
      return '';
    }
  })();
  const looksLikePlaylist =
    /mpegurl|vnd\.apple/i.test(contentType) || pathname.endsWith('.m3u8') || pathname.endsWith('.m3u');

  if (looksLikePlaylist) {
    const text = await upstream.text();
    const rewritten = rewritePlaylist(text, upstream.url || target, origin, customHeaders);
    return new Response(rewritten, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  const responseHeaders = passthroughHeaders(upstream);
  if (range && !responseHeaders.has('content-range')) {
    // Some origins ignore Range and return 200; let the browser handle it.
    responseHeaders.delete('content-length');
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export async function handleImageProxy(c: Context): Promise<Response> {
  const target = c.req.query('url');
  if (!target || !/^https?:\/\//i.test(target)) {
    return c.json({ ok: false, error: { code: 'bad_url', message: '缺少合法的 url 参数' } }, 400);
  }
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
  };
  const referer = c.req.query('referer');
  if (referer) headers.Referer = referer;
  try {
    const upstream = await httpFetch(target, { headers, redirect: 'follow', timeoutMs: 20_000 } as any);
    if (!upstream.ok) {
      return new Response('', { status: upstream.status });
    }
    const buffer = await upstream.arrayBuffer();
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'image/jpeg',
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (error) {
    return new Response('', { status: 502 });
  }
}
