/**
 * 局域网 TCP 扫描兜底。
 *
 * 为什么需要：Docker Desktop / 部分 bridge 网络不转发 SSDP 组播，
 * 宿主机能看到电视/投影仪，容器里却一台都搜不到。TCP 通常是通的，
 * 所以按网页访问时的局域网网段（Host 头）扫常见 UPnP 端口，
 * 找到端口后再拉 /description.xml。
 *
 * 只在 SSDP 一个设备都没发现时触发，且只扫私有 IPv4 的 /24。
 */
import net from 'node:net';
import { log as rootLog } from '../log.mjs';
import { fetchDevicesFromDescription } from './description.mjs';

const PRIVATE_V4 =
  /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

export function isPrivateIPv4(host) {
  return PRIVATE_V4.test(String(host || ''));
}

/** 从 http://192.168.1.10:7024 取 192.168.1，非私有地址返回 '' */
export function lanPrefixFromBase(base) {
  try {
    const host = new URL(base).hostname;
    if (!isPrivateIPv4(host)) return '';
    const parts = host.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}`;
  } catch {
    return '';
  }
}

function probePort(host, port, timeout) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeout);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function probePhase(prefix, ports, timeout, concurrency) {
  const targets = [];
  for (let i = 1; i < 255; i += 1) {
    for (const port of ports) targets.push([`${prefix}.${i}`, port]);
  }

  const open = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const [host, port] = targets[cursor];
      cursor += 1;
      if (await probePort(host, port, timeout)) open.push([host, port]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
  return open;
}

async function readDescriptions(open, log) {
  const devices = [];
  const seen = new Set();

  // 端口开得多时避免每个都拉一遍描述
  for (const [host, port] of open.slice(0, 32)) {
    let foundForHost = false;
    for (const path of ['/description.xml', '/rootDesc.xml']) {
      if (foundForHost) break;
      try {
        const list = await fetchDevicesFromDescription(`http://${host}:${port}${path}`, {
          timeout: 4000,
          log,
        });
        for (const device of list) {
          if (!device.services?.avTransport || seen.has(device.id)) continue;
          seen.add(device.id);
          devices.push(device);
          foundForHost = true;
        }
      } catch {
        /* 该端口不是 UPnP，换下一个 */
      }
    }
  }

  return devices;
}

/**
 * 分阶段扫描，避免一次性对 /24 发几千个连接把 Docker NAT 打满：
 *   1. 腾讯极光常用 39520
 *   2. 标准 UPnP 49152 / 49153
 *   3. 其余常见端口
 * 只要某一阶段找到设备就停止。
 *
 * @param {object} opts
 * @param {string} opts.base 网页访问投屏服务用的地址，例如 http://192.168.1.10:7024
 * @param {number[]} opts.ports 要扫的 TCP 端口
 * @param {number} [opts.timeout] 单端口连接超时（毫秒）
 * @param {number} [opts.concurrency] 并发数
 */
export async function scanLan({
  base,
  ports = [39520, 49152, 49153, 49154, 9197, 8080],
  timeout = 500,
  concurrency = 48,
  log = rootLog,
} = {}) {
  const prefix = lanPrefixFromBase(base);
  if (!prefix) return [];

  const started = Date.now();
  const budget = 12000;
  const ordered = [...new Set(ports)];
  const phases = [ordered.slice(0, 1), ordered.slice(1, 3), ordered.slice(3)].filter(
    (phase) => phase.length,
  );
  const devices = [];
  const seen = new Set();

  for (const phase of phases) {
    if (Date.now() - started > budget) {
      log.info('局域网扫描超出时间预算，提前结束');
      break;
    }
    const phaseStarted = Date.now();
    const open = await probePhase(prefix, phase, timeout, concurrency);
    log.info(
      `局域网扫描端口 ${phase.join(',')}：开放 ${open.length} 个（${Date.now() - phaseStarted}ms）`,
    );
    if (!open.length) continue;

    const found = await readDescriptions(open, log);
    for (const device of found) {
      if (seen.has(device.id)) continue;
      seen.add(device.id);
      devices.push(device);
    }
    // 找到就收工，别继续扫其他端口加重 NAT
    if (devices.length) break;
  }

  log.info(`局域网扫描发现 ${devices.length} 台可投屏设备（${Date.now() - started}ms）`);
  return devices;
}

export default scanLan;
