import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { discoverDlna, playDlna } from './dlna';
import type { CastPlayPayload, CastSendResult, CastTarget } from '../../../shared/api';

interface CastDevice {
  id: string;
  name: string;
  ip: string;
  port: number;
  platform: string;
  lastSeen: number;
}

const devices = new Map<string, CastDevice>();

function isIpv4(value: string): boolean {
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) return false;
  return value.split('.').every((part) => Number(part) >= 0 && Number(part) <= 255);
}

function isPrivateIpv4(value: string): boolean {
  const [a, b] = value.split('.').map(Number);
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function normalizeIp(raw: string | undefined): string {
  const value = (raw || '').replace(/^::ffff:/, '').split(',')[0].trim();
  if (!value || !isIpv4(value) || value === '0.0.0.0') throw new Error('无效的投屏地址');
  if (!isPrivateIpv4(value)) throw new Error('投屏地址必须是局域网 IPv4');
  return value;
}

function online(device: CastDevice): boolean {
  return Date.now() - device.lastSeen < 90_000;
}

function toTarget(device: CastDevice): CastTarget {
  return {
    id: device.id,
    name: device.name,
    ip: device.ip,
    port: device.port,
    platform: device.platform,
    protocol: 'aurora',
    lastSeen: new Date(device.lastSeen).toISOString(),
    online: online(device),
  };
}

export interface RegisterCastInput {
  deviceId?: string;
  name?: string;
  ip?: string;
  port?: number;
  platform?: string;
  remoteIp?: string;
}

export function registerCastDevice(input: RegisterCastInput): CastTarget {
  const ip = normalizeIp(input.ip || input.remoteIp);
  const port = Number(input.port || 8898);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('无效的投屏端口');
  const id = (input.deviceId || `cast-${randomUUID()}`).slice(0, 80);
  const device: CastDevice = {
    id,
    name: (input.name || 'Aurora TV').slice(0, 60),
    ip,
    port,
    platform: (input.platform || 'android-tv').slice(0, 30),
    lastSeen: Date.now(),
  };
  devices.set(id, device);
  return toTarget(device);
}

export function unregisterCastDevice(id: string): void {
  devices.delete(id);
}

export async function listCastTargets(refresh = false): Promise<CastTarget[]> {
  for (const [id, device] of devices) {
    if (!online(device)) devices.delete(id);
  }
  const aurora = [...devices.values()]
    .filter((device) => device.ip !== '127.0.0.1' && device.ip !== 'localhost')
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .map(toTarget);
  return [...aurora, ...await discoverDlna(refresh)];
}

export async function sendCast(targetId: string, payload: CastPlayPayload): Promise<CastSendResult> {
  if (targetId.startsWith('dlna-')) return playDlna(targetId, payload);
  const device = devices.get(targetId);
  if (!device) throw new Error('电视不在线，请确认电视端已打开极光影视');
  if (!online(device)) {
    devices.delete(targetId);
    throw new Error('电视已离线，请重新连接');
  }
  if (!/^https?:\/\//i.test(payload.url || '')) throw new Error('投屏地址无效');

  const body = JSON.stringify({ ...payload, target: device.name });
  const status = await new Promise<number>((resolve, reject) => {
    let settled = false;
    const finish = (value: number) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const request = http.request(
      {
        hostname: device.ip,
        port: device.port,
        path: '/cast',
        method: 'POST',
        timeout: 3000,
        agent: false,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'Connection': 'close',
          'X-Aurora-Cast': '1',
        },
      },
      (response) => {
        response.on('data', () => undefined);
        response.on('end', () => finish(response.statusCode || 0));
        response.on('error', () => finish(202));
      },
    );
    request.on('timeout', () => {
      request.destroy();
      finish(202);
    });
    request.on('error', reject);
    request.on('finish', () => {
      // The receiver may close the control connection immediately after
      // handing the URL to ExoPlayer. A flushed request is enough to consider
      // the command delivered; a missing TV still fails at the TCP layer.
      setTimeout(() => finish(202), 700);
    });
    request.end(body);
  });
  if (status < 200 || status >= 300) throw new Error(`电视拒绝投屏（HTTP ${status}）`);
  device.lastSeen = Date.now();
  return { target: device.name, delivered: true };
}
