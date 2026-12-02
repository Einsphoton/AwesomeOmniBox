/**
 * SSDP 设备发现（UDP 组播 239.255.255.250:1900）。
 *
 * 兼容性说明：
 *   - Docker 默认 bridge 网络下组播出去一般没问题（设备是单播回包），
 *     但如果搜不到设备，请换成 network_mode: host，这是最稳的。
 *   - 多网卡机器会把 M-SEARCH 从默认路由那网卡发出去，通常就是局域网网卡。
 */
import dgram from 'node:dgram';
import { log as rootLog } from '../log.mjs';

export const SSDP_ADDR = '239.255.255.250';
export const SSDP_PORT = 1900;

export const DEFAULT_TARGETS = [
  'urn:schemas-upnp-org:device:MediaRenderer:1',
  'urn:schemas-upnp-org:service:AVTransport:1',
];

function parseHeaders(text) {
  const headers = {};
  for (const line of text.split(/\r?\n/).slice(1)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
  }
  return headers;
}

function buildSearch(st, mx) {
  return Buffer.from(
    [
      'M-SEARCH * HTTP/1.1',
      `HOST: ${SSDP_ADDR}:${SSDP_PORT}`,
      'MAN: "ssdp:discover"',
      `MX: ${mx}`,
      `ST: ${st}`,
      'USER-AGENT: OmniBoxCast/1.0 UPnP/1.1',
      '',
      '',
    ].join('\r\n'),
    'utf8',
  );
}

/**
 * 发送 M-SEARCH 并收集响应。
 * @returns {Promise<Array<{location:string, st:string, usn:string, server:string, ip:string}>>}
 */
export function ssdpDiscover({
  targets = DEFAULT_TARGETS,
  timeout = 5000,
  iface = '',
  all = false,
  log = rootLog,
} = {}) {
  const searchTargets = all ? [...new Set([...targets, 'ssdp:all'])] : targets;
  return new Promise((resolve) => {
    const found = new Map();
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let closed = false;

    const finish = () => {
      if (closed) return;
      closed = true;
      try {
        socket.close();
      } catch {}
      resolve([...found.values()]);
    };

    socket.on('error', (err) => {
      log.warn('SSDP socket 异常', err?.message);
      finish();
    });

    socket.on('message', (msg, rinfo) => {
      const text = msg.toString('utf8');
      if (!/^HTTP\/1\.1 200/i.test(text)) return;
      const headers = parseHeaders(text);
      const location = headers.location;
      if (!location) return;
      const key = headers.usn || location;
      if (found.has(key)) return;
      found.set(key, {
        location,
        st: headers.st || '',
        usn: headers.usn || '',
        server: headers.server || '',
        ip: rinfo.address,
      });
    });

    socket.bind(() => {
      try {
        socket.setMulticastTTL(2);
        socket.setMulticastLoopback(true);
        if (iface) socket.setMulticastInterface(iface);
      } catch (err) {
        log.warn('设置组播网卡失败', iface, err?.message);
      }
      let round = 0;
      const sendAll = () => {
        for (const st of searchTargets) {
          try {
            socket.send(buildSearch(st, 2), SSDP_PORT, SSDP_ADDR);
          } catch (err) {
            log.debug('SSDP 发送失败', err?.message);
          }
        }
        round += 1;
      };
      sendAll();
      const timer = setInterval(() => {
        if (round >= 3) {
          clearInterval(timer);
          return;
        }
        sendAll();
      }, 800);
      setTimeout(() => {
        clearInterval(timer);
        // 等最后一轮回包
        setTimeout(finish, 400);
      }, timeout);
    });
  });
}

export default ssdpDiscover;
