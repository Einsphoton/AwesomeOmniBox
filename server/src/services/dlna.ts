import { createHash } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { isIP } from 'node:net';
import { load } from 'cheerio';
import type { CastPlayPayload, CastTarget } from '../../../shared/api';

const scanMessages = [
  'urn:schemas-upnp-org:device:MediaRenderer:1',
  'urn:schemas-upnp-org:service:AVTransport:1',
].map((target) => [
  'M-SEARCH * HTTP/1.1', 'HOST: 239.255.255.250:1900', 'MAN: "ssdp:discover"',
  'MX: 1', `ST: ${target}`, '', '',
].join('\r\n'));

interface Renderer {
  target: CastTarget;
  control: URL;
  service: string;
}

let renderers = new Map<string, Renderer>();
let scan: Promise<CastTarget[]> | undefined;
let scannedAt = 0;

function lanAddress(ip: string): boolean {
  if (isIP(ip) !== 4) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

function collectLocations(): Promise<URL[]> {
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    const locations = new Map<string, URL>();
    let closed = false;
    const timer = setTimeout(finish, 1500);
    function finish() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      socket.close();
      resolve([...locations.values()]);
    }
    socket.on('error', finish);
    socket.on('message', (message, sender) => {
      if (locations.size >= 32 || !lanAddress(sender.address)) return;
      const location = /^location:\s*(\S+)/im.exec(message.toString())?.[1];
      if (!location) return;
      try {
        const url = new URL(location);
        if (url.protocol === 'http:' && url.hostname === sender.address && !url.username && !url.password) {
          locations.set(url.href, url);
        }
      } catch {
        // Ignore malformed discovery replies.
      }
    });
    socket.bind(0, () => {
      socket.setMulticastTTL(2);
      for (const message of scanMessages) socket.send(message, 1900, '239.255.255.250', () => undefined);
    });
  });
}

async function readRenderer(location: URL): Promise<Renderer> {
  const response = await fetch(location, { redirect: 'error', signal: AbortSignal.timeout(1500) });
  if (!response.ok) throw new Error('Unable to read DLNA device');
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty DLNA device description');
  for (;;) {
    const result = await reader.read();
    if (result.done) break;
    size += result.value.length;
    if (size > 128 * 1024) {
      void reader.cancel();
      throw new Error('DLNA description too large');
    }
    chunks.push(result.value);
  }
  const xml = load(Buffer.concat(chunks).toString(), { xmlMode: true });
  for (const element of xml('device').toArray()) {
    const device = xml(element);
    if (!/^urn:schemas-upnp-org:device:MediaRenderer:\d+$/.test(device.children('deviceType').text().trim())) continue;
    for (const candidate of device.children('serviceList').children('service').toArray()) {
      const line = xml(candidate);
      const service = line.children('serviceType').text().trim();
      const path = line.children('controlURL').text().trim();
      if (!/^urn:schemas-upnp-org:service:AVTransport:\d+$/.test(service) || !path) continue;
      const base = xml('URLBase').first().text().trim() || location.href;
      const control = new URL(path, base);
      if (control.hostname !== location.hostname || control.protocol !== 'http:' || control.username || control.password) continue;
      const id = 'dlna-' + createHash('sha256').update(`${location.hostname}|${device.children('UDN').text().trim() || control.href}`).digest('hex').slice(0, 24);
      return {
        service, control,
        target: {
          id, name: device.children('friendlyName').text().trim().slice(0, 80) || 'DLNA 播放器',
          ip: control.hostname, port: Number(control.port || 80), platform: 'DLNA', protocol: 'dlna',
          online: true, lastSeen: new Date().toISOString(),
        },
      };
    }
  }
  throw new Error('No AVTransport service found');
}

export function discoverDlna(force = false): Promise<CastTarget[]> {
  if (scan) return scan;
  if (!force && Date.now() - scannedAt < 8000) return Promise.resolve([...renderers.values()].map(({ target }) => target));
  scan = (async () => {
    const locations = await collectLocations();
    const results = await Promise.allSettled(locations.map(readRenderer));
    renderers = new Map(results.flatMap((item) => item.status === 'fulfilled' ? [[item.value.target.id, item.value]] : []));
    scannedAt = Date.now();
    return [...renderers.values()].map(({ target }) => target);
  })().finally(() => { scan = undefined; });
  return scan;
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]!);
}

async function action(renderer: Renderer, name: string, args: Record<string, string> = {}) {
  const parameters = Object.entries({ InstanceID: '0', ...args }).map(([key, value]) => `<${key}>${escapeXml(value)}</${key}>`).join('');
  const body = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${name} xmlns:u="${renderer.service}">${parameters}</u:${name}></s:Body></s:Envelope>`;
  const response = await fetch(renderer.control, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(2800),
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${renderer.service}#${name}"` },
    body,
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`DLNA 设备拒绝了 ${name}（HTTP ${response.status}）`);
}

export function mediaContentType(url: string, hls?: boolean): string {
  if (hls || /\.m3u8(?:[?#]|$)/i.test(url)) return 'application/vnd.apple.mpegurl';
  if (/\.webm(?:[?#]|$)/i.test(url)) return 'video/webm';
  if (/\.mkv(?:[?#]|$)/i.test(url)) return 'video/x-matroska';
  return 'video/mp4';
}

function timeCode(seconds: number): string {
  const value = Math.floor(seconds);
  return [Math.floor(value / 3600), Math.floor(value / 60) % 60, value % 60]
    .map((part) => String(part).padStart(2, '0')).join(':');
}

export async function playDlna(targetId: string, payload: CastPlayPayload) {
  const renderer = renderers.get(targetId);
  if (!renderer || Date.now() - scannedAt > 90_000) throw new Error('设备已离线，请重新搜索');
  const link = new URL(payload.url);
  if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password) throw new Error('投屏地址无效');
  const url = escapeXml(link.href);
  const title = escapeXml([payload.title, payload.episode].filter(Boolean).join(' · '));
  const mime = mediaContentType(link.href, payload.hls);
  const metadata = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="1" parentID="0" restricted="1"><dc:title>${title}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:${mime}:*">${url}</res></item></DIDL-Lite>`;
  await action(renderer, 'SetAVTransportURI', { CurrentURI: link.href, CurrentURIMetaData: metadata });
  await action(renderer, 'Play', { Speed: '1' });
  if (payload.position && Number.isFinite(payload.position) && payload.position > 0) {
    await action(renderer, 'Seek', { Unit: 'REL_TIME', Target: timeCode(payload.position) }).catch(() => undefined);
  }
  return { target: renderer.target.name, delivered: true };
}
