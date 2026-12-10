import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { config } from './env';

let proxyAgent: ProxyAgent | null = null;

function dispatcher() {
  if (!config.proxy) return undefined;
  if (!proxyAgent) proxyAgent = new ProxyAgent(config.proxy);
  return proxyAgent;
}

export async function httpFetch(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const controller = new AbortController();
  const timeout = init.timeoutMs || 30000;
  const timer = setTimeout(() => controller.abort(new Error(`request timeout after ${timeout}ms`)), timeout);
  try {
    const response = await undiciFetch(url, {
      ...init,
      signal: controller.signal,
      dispatcher: dispatcher(),
    } as any);
    return response as unknown as Response;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchText(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const response = await httpFetch(url, init);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${url}: ${text.slice(0, 160)}`);
  }
  return text;
}

export async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const text = await fetchText(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      'User-Agent': 'AuroraHub/1.0',
      ...(init.headers || {}),
    },
  });
  return JSON.parse(text) as T;
}

export async function fetchBuffer(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const response = await httpFetch(url, init);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}
