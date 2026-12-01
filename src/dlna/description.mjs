/**
 * 解析 UPnP 设备描述 XML，抽出 AVTransport / RenderingControl 的控制地址。
 *
 * 这里手写了一个宽松的解析器，不引第三方 XML 库：
 * DLNA 设备描述结构很固定，用正则 + 嵌套计数足够稳，还能少一个依赖。
 */
import { log as rootLog } from '../log.mjs';

const SERVICE_TYPES = {
  AVTransport: 'urn:schemas-upnp-org:service:AVTransport:1',
  RenderingControl: 'urn:schemas-upnp-org:service:RenderingControl:1',
  ConnectionManager: 'urn:schemas-upnp-org:service:ConnectionManager:1',
};

function tag(text, name) {
  const re = new RegExp(`<(?:[\\w-]+:)?${name}>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i');
  const m = re.exec(text);
  if (!m) return '';
  return decodeEntities(m[1].trim());
}

function decodeEntities(value) {
  return String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

/** 逐字符扫描出所有 <device> 块，支持嵌套 */
function extractDeviceBlocks(xml) {
  const blocks = [];
  const re = /<device(\s[^>]*)?>|<\/device>/g;
  let depth = 0;
  let start = -1;
  let m;
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        blocks.push(xml.slice(start, m.index + m[0].length));
        start = -1;
      }
    } else {
      if (depth === 0) start = m.index;
      depth += 1;
    }
  }
  return blocks;
}

function extractServices(block) {
  const services = [];
  const re = /<service(\s[^>]*)?>([\s\S]*?)<\/service>/g;
  let m;
  while ((m = re.exec(block))) {
    const body = m[2];
    const serviceType = tag(body, 'serviceType');
    const controlURL = tag(body, 'controlURL');
    if (!serviceType || !controlURL) continue;
    services.push({ serviceType, controlURL, scpdURL: tag(body, 'SCPDURL') });
  }
  return services;
}

function absolute(url, base) {
  try {
    return new URL(url, base).toString();
  } catch {
    return url;
  }
}

/**
 * @param {string} xml 设备描述 XML
 * @param {string} location 描述文件地址（用来解析相对 controlURL）
 * @returns {Array<object>} 设备列表
 */
export function parseDeviceDescription(xml, location) {
  const devices = [];
  for (const block of extractDeviceBlocks(xml)) {
    const services = extractServices(block);
    const deviceType = tag(block, 'deviceType');
    const avTransport = services.find((s) => /AVTransport:1$/i.test(s.serviceType));
    const renderingControl = services.find((s) => /RenderingControl:1$/i.test(s.serviceType));
    const connectionManager = services.find((s) => /ConnectionManager:1$/i.test(s.serviceType));

    // 只收能被控制播放的渲染器：标准 MediaRenderer，或至少带 AVTransport 的设备
    const isRenderer = /MediaRenderer/i.test(deviceType) || Boolean(avTransport);
    if (!isRenderer) continue;

    const udn = tag(block, 'UDN');
    const name = tag(block, 'friendlyName');
    if (!name) continue;

    devices.push({
      protocol: 'dlna',
      id: udn || location,
      name,
      model: tag(block, 'modelName'),
      manufacturer: tag(block, 'manufacturer'),
      deviceType,
      location,
      services: {
        avTransport: avTransport
          ? { type: avTransport.serviceType, url: absolute(avTransport.controlURL, location) }
          : null,
        renderingControl: renderingControl
          ? { type: renderingControl.serviceType, url: absolute(renderingControl.controlURL, location) }
          : null,
        connectionManager: connectionManager
          ? { type: connectionManager.serviceType, url: absolute(connectionManager.controlURL, location) }
          : null,
      },
    });
  }
  return devices;
}

/** 拉取并解析一个设备描述地址 */
export async function fetchDevicesFromDescription(location, { timeout = 5000, log = rootLog } = {}) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    const res = await fetch(location, {
      signal: controller.signal,
      headers: { 'user-agent': 'OmniBoxCast/1.0 UPnP/1.1' },
    });
    clearTimeout(timer);
    if (!res.ok) {
      log.debug('描述文件返回异常', res.status, location);
      return [];
    }
    const xml = await res.text();
    return parseDeviceDescription(xml, location);
  } catch (err) {
    log.debug('描述文件拉取失败', err?.message, location);
    return [];
  }
}

export { SERVICE_TYPES };
export default parseDeviceDescription;
