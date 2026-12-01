/**
 * UPnP / SOAP 控制调用（AVTransport、RenderingControl）。
 * 所有 DLNA 电视、投影仪都吃这套标准动作。
 */
import http from 'node:http';
import https from 'node:https';
import { escapeXml } from '../util.mjs';
import { log as rootLog } from '../log.mjs';

/** 解析 <Tag>value</Tag>，容忍命名空间前缀 */
export function extractTag(xml, name) {
  const re = new RegExp(`<(?:[\\w-]+:)?${name}>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i');
  const m = re.exec(xml);
  if (!m) return '';
  return m[1]
    .trim()
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function buildEnvelope(serviceType, action, args = {}) {
  const inner = Object.entries(args)
    .map(([key, value]) => `<${key}>${escapeXml(value)}</${key}>`)
    .join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ' +
    's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action} xmlns:u="${serviceType}">${inner}</u:${action}></s:Body>` +
    '</s:Envelope>'
  );
}

export class SoapError extends Error {
  constructor(message, { action, status, fault } = {}) {
    super(message);
    this.name = 'SoapError';
    this.action = action;
    this.status = status;
    this.fault = fault;
  }
}

/**
 * 发一个 SOAP POST。
 *
 * 这里不用 fetch 而用 node:http，是为了保住 Header 的大小写——
 * 一部分老电视的 UPnP 栈对 `SOAPAction` 的大小写是敏感的，fetch 会把头名全部小写化。
 */
function soapRequest(controlUrl, serviceType, action, body, timeout, log) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(controlUrl);
    } catch {
      reject(new SoapError(`控制地址无效: ${controlUrl}`, { action }));
      return;
    }
    const lib = target.protocol === 'https:' ? https : http;
    const payload = Buffer.from(body, 'utf8');
    let settled = false;

    const req = lib.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset="utf-8"',
          SOAPAction: `"${serviceType}#${action}"`,
          'User-Agent': 'OmniBoxCast/1.0 UPnP/1.1',
          'Content-Length': payload.length,
          Connection: 'close',
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const text = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode || 0;
          if (status < 200 || status >= 300) {
            const fault = extractTag(text, 'faultstring') || extractTag(text, 'errorDescription');
            log.debug('SOAP 失败', { action, status, fault, controlUrl });
            reject(new SoapError(fault || `设备返回 ${status}`, { action, status, fault }));
            return;
          }
          resolve(text);
        });
      },
    );

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      req.destroy();
      reject(new SoapError('设备响应超时', { action }));
    }, timeout);

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new SoapError(`设备连接失败: ${err?.message}`, { action }));
    });

    req.end(payload);
  });
}

/**
 * 调用一个 UPnP 动作。
 * @returns {Promise<string>} 原始响应体
 */
export async function invoke(controlUrl, serviceType, action, args = {}, { timeout = 8000, log = rootLog } = {}) {
  const body = buildEnvelope(serviceType, action, args);
  return soapRequest(controlUrl, serviceType, action, body, timeout, log);
}

/** 把 "01:23:45" / "00:00:12.345" 转成秒 */
export function parseTimeToSeconds(value) {
  if (!value || typeof value !== 'string') return 0;
  const parts = value.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

/** 把秒转成 "HH:MM:SS" */
export function secondsToTime(total) {
  const s = Math.max(0, Math.floor(Number(total) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export default invoke;
