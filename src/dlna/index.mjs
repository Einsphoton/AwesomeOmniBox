/**
 * DLNA 投屏：发现 + 播放控制。
 *
 * 典型流程：
 *   SetAVTransportURI -> Play
 * 之后可以 Pause / Stop / Seek / GetPositionInfo / GetTransportInfo / SetVolume。
 *
 * 兼容性坑（都在代码里做了降级）：
 *   - 部分电视不接受带 DIDL 元数据（CurrentURIMetaData），失败就重试空元数据；
 *   - 部分电视只认 ConnectionManager，不看 protocolInfo，元数据写得宽松一点；
 *   - 有些设备 AVTransport 在 embedded device 里，描述解析已经递归处理。
 */
import { log as rootLog } from '../log.mjs';
import { escapeXml } from '../util.mjs';
import { ssdpDiscover } from './ssdp.mjs';
import { scanLan } from './scan.mjs';
import { fetchDevicesFromDescription } from './description.mjs';
import { invoke, extractTag, parseTimeToSeconds, secondsToTime } from './control.mjs';

const AV_SERVICE = 'urn:schemas-upnp-org:service:AVTransport:1';
const RC_SERVICE = 'urn:schemas-upnp-org:service:RenderingControl:1';

/** DLNA 播放器对 protocolInfo 比较敏感，尽量给全 */
const DLNA_FLAGS = '01700000000000000000000000000000';

/** SinkProtocolInfo 里 HLS 的各种写法 */
const HLS_MIMES = new Set([
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'application/mpegurl',
  'audio/mpegurl',
  'audio/x-mpegurl',
]);

/** 设备能力缓存时长：电视重启/换输入源后能力不会变，缓存久一点 */
const SINK_TTL = 10 * 60 * 1000;

export function buildProtocolInfo(mime) {
  return `http-get:*:${mime}:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=${DLNA_FLAGS}`;
}

/**
 * 解析 ConnectionManager 的 SinkProtocolInfo，取出电视声明能播的 MIME。
 * 形如 http-get:*:video/mp4:*,http-get:*:video/mpeg:*,...
 */
export function parseSinkProtocolInfo(value) {
  const out = new Set();
  for (const item of String(value || '').split(',')) {
    const parts = item.trim().split(':');
    if (parts.length < 3) continue;
    const mime = String(parts[2] || '').trim().toLowerCase();
    if (mime) out.add(mime);
  }
  return out;
}

/** 一组 MIME 里是否包含 HLS */
export function mimesSupportHls(mimes) {
  if (!mimes) return null;
  if (mimes.has('*/*') || mimes.has('video/*')) return true;
  for (const mime of HLS_MIMES) if (mimes.has(mime)) return true;
  return false;
}

export function buildDidlMetadata({ title, url, mime }) {
  return (
    '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
    'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">' +
    '<item id="0" parentID="-1" restricted="1">' +
    `<dc:title>${escapeXml(title || 'OmniBox')}</dc:title>` +
    '<upnp:class>object.item.videoItem</upnp:class>' +
    `<res protocolInfo="${buildProtocolInfo(mime)}">${escapeXml(url)}</res>` +
    '</item></DIDL-Lite>'
  );
}

export class DlnaProvider {
  constructor({ config, log = rootLog }) {
    this.config = config;
    this.log = log.child('[dlna]');
    /** @type {Map<string, object>} */
    this.devices = new Map();
    this.lastDiscoverAt = 0;
    this.discovering = null;
    /** @type {Map<string, {at:number, mimes:Set<string>|null}>} */
    this.sinkCache = new Map();
  }

  /** 服务地址 */
  #av(device) {
    const svc = device?.services?.avTransport;
    if (!svc) throw new Error('该设备不支持 AVTransport，无法投屏');
    return svc;
  }

  #rc(device) {
    return device?.services?.renderingControl;
  }

  /**
   * 搜索局域网内的 DLNA 渲染设备。
   * @param {{refresh?: boolean, timeout?: number}} opts
   */
  async discover({ refresh = false, timeout, lanBase = '' } = {}) {
    const ttl = this.config.discoveryCache;
    if (!refresh && Date.now() - this.lastDiscoverAt < ttl && this.devices.size) {
      return [...this.devices.values()];
    }
    if (this.discovering) return this.discovering;

    this.discovering = (async () => {
      const started = Date.now();
      const responses =
        this.config.ssdpEnabled === false
          ? []
          : await ssdpDiscover({
              timeout: timeout || this.config.discoveryTimeout,
              iface: this.config.ssdpInterface,
              all: this.config.ssdpAll,
              log: this.log,
            });
      this.log.debug(`SSDP 响应 ${responses.length} 条`);

      const locations = new Map();
      for (const r of responses) locations.set(r.location, r);

      // 手动配置的设备描述地址（SSDP 搜不到时的兜底）
      for (const url of this.config.seedDevices) {
        if (!locations.has(url)) locations.set(url, { location: url, ip: '', seed: true });
      }

      const settled = await Promise.all(
        [...locations.keys()].map((location) => fetchDevicesFromDescription(location, { log: this.log })),
      );

      const next = new Map();
      for (const list of settled) {
        for (const dev of list) {
          if (!dev.services.avTransport) continue;
          next.set(dev.id, dev);
        }
      }

      // 合并旧设备：某次搜索漏掉了不至于让列表闪没
      for (const [id, dev] of this.devices) {
        if (!next.has(id) && Date.now() - this.lastDiscoverAt < 60_000) next.set(id, dev);
      }

      // Docker bridge 挡住组播时，按网页访问的局域网网段做 TCP 扫描兜底。
      // 已经配置了手动设备就不再扫，避免投影仪离线时反复扫全网。
      const scanBase = lanBase || this.config.publicBase;
      const hasManualDevices = this.config.seedDevices.length > 0;
      if (!next.size && this.config.lanScanEnabled && scanBase && !hasManualDevices) {
        try {
          const scanned = await scanLan({
            base: scanBase,
            ports: this.config.lanScanPorts,
            timeout: this.config.lanScanTimeout,
            concurrency: this.config.lanScanConcurrency,
            log: this.log,
          });
          for (const dev of scanned) next.set(dev.id, dev);
        } catch (err) {
          this.log.warn('局域网扫描失败', err?.message);
        }
      }

      this.devices = next;
      this.lastDiscoverAt = Date.now();
      this.discovering = null;
      this.log.info(`发现 ${next.size} 个 DLNA 设备（${Date.now() - started}ms）`);
      return [...next.values()];
    })();

    try {
      return await this.discovering;
    } finally {
      this.discovering = null;
    }
  }

  /** 手动添加：直接拉一个设备描述地址，成功后并入设备列表 */
  async addByDescription(location) {
    const list = await fetchDevicesFromDescription(location, { timeout: 6000, log: this.log });
    const added = [];
    for (const dev of list) {
      if (!dev.services?.avTransport) continue;
      this.devices.set(dev.id, dev);
      added.push(dev);
    }
    if (added.length) this.lastDiscoverAt = Date.now();
    return added;
  }

  get(id) {
    return this.devices.get(id) || null;
  }

  /** 对外暴露的精简设备信息 */
  publicList() {
    return [...this.devices.values()].map((d) => ({
      id: d.id,
      name: d.name,
      protocol: 'dlna',
      model: d.model,
      manufacturer: d.manufacturer,
      supportsVolume: Boolean(d.services.renderingControl),
    }));
  }

  /**
   * 电视自己声明支持的 MIME 集合（ConnectionManager/SinkProtocolInfo）。
   * 拿不到（设备没有 ConnectionManager 或调用失败）时返回 null，表示「未知」，
   * 调用方应当按「可能支持」处理，不要因为查不到就降级。
   */
  async sinkMimes(device) {
    const cached = this.sinkCache.get(device.id);
    if (cached && Date.now() - cached.at < SINK_TTL) return cached.mimes;

    let mimes = null;
    const cm = device?.services?.connectionManager;
    if (cm) {
      try {
        const xml = await invoke(
          cm.url,
          cm.type || 'urn:schemas-upnp-org:service:ConnectionManager:1',
          'GetProtocolInfo',
          {},
          { timeout: 3500, log: this.log },
        );
        const parsed = parseSinkProtocolInfo(extractTag(xml, 'SinkProtocolInfo'));
        if (parsed.size) mimes = parsed;
      } catch (err) {
        this.log.debug('GetProtocolInfo 失败', device.name, err.message);
      }
    }
    this.sinkCache.set(device.id, { at: Date.now(), mimes });
    return mimes;
  }

  /** 电视是否声明支持某个 MIME；null 表示能力未知 */
  async supportsMime(device, mime) {
    const mimes = await this.sinkMimes(device);
    if (!mimes) return null;
    const want = String(mime || '').toLowerCase();
    if (!want) return null;
    if (mimes.has(want)) return true;
    if (mimes.has('*/*') || mimes.has('video/*')) return true;
    if (HLS_MIMES.has(want)) {
      for (const alias of HLS_MIMES) if (mimes.has(alias)) return true;
    }
    return false;
  }

  /** 电视是否声明支持 HLS；null 表示未知 */
  async supportsHls(device) {
    return mimesSupportHls(await this.sinkMimes(device));
  }

  async play(device, { url, mime = 'video/mp4', title = 'OmniBox' }) {
    const av = this.#av(device);
    const metadata = buildDidlMetadata({ title, url, mime });
    try {
      await invoke(av.url, av.type || AV_SERVICE, 'SetAVTransportURI', {
        InstanceID: 0,
        CurrentURI: url,
        CurrentURIMetaData: metadata,
      });
    } catch (err) {
      this.log.warn('带元数据设置失败，改用空元数据重试', err.message);
      await invoke(av.url, av.type || AV_SERVICE, 'SetAVTransportURI', {
        InstanceID: 0,
        CurrentURI: url,
        CurrentURIMetaData: '',
      });
    }
    return this.#startPlayback(device);
  }

  /**
   * 发 Play。部分电视在 SetAVTransportURI 后会自动开播，此时再发 Play 会返回 701
   * （Transition not available）。这种情况查一次状态，确实在播就算成功。
   */
  async #startPlayback(device) {
    const av = this.#av(device);
    try {
      await invoke(av.url, av.type || AV_SERVICE, 'Play', { InstanceID: 0, Speed: '1' });
    } catch (err) {
      const info = await invoke(
        av.url,
        av.type || AV_SERVICE,
        'GetTransportInfo',
        { InstanceID: 0 },
        { timeout: 3000, log: this.log },
      ).catch(() => '');
      const state = extractTag(info, 'CurrentTransportState');
      if (/^(PLAYING|TRANSITIONING)$/.test(state)) {
        this.log.debug('Play 返回错误但设备已在播放，忽略', err.message, state);
        return { ok: true };
      }
      throw err;
    }
    return { ok: true };
  }

  async pause(device) {
    const av = this.#av(device);
    await invoke(av.url, av.type || AV_SERVICE, 'Pause', { InstanceID: 0 });
    return { ok: true };
  }

  async resume(device) {
    return this.#startPlayback(device);
  }

  async stop(device) {
    const av = this.#av(device);
    await invoke(av.url, av.type || AV_SERVICE, 'Stop', { InstanceID: 0 });
    return { ok: true };
  }

  async seek(device, seconds) {
    const av = this.#av(device);
    await invoke(av.url, av.type || AV_SERVICE, 'Seek', {
      InstanceID: 0,
      Unit: 'REL_TIME',
      Target: secondsToTime(seconds),
    });
    return { ok: true };
  }

  async setVolume(device, volume) {
    const rc = this.#rc(device);
    if (!rc) return { ok: false, unsupported: true };
    await invoke(rc.url, rc.type || RC_SERVICE, 'SetVolume', {
      InstanceID: 0,
      Channel: 'Master',
      DesiredVolume: Math.max(0, Math.min(100, Math.round(volume))),
    });
    return { ok: true };
  }

  /** 查询播放状态与进度 */
  async status(device) {
    const av = this.#av(device);
    const out = { transport: 'UNKNOWN', position: 0, duration: 0, volume: null, currentUrl: '' };
    try {
      const info = await invoke(
        av.url,
        av.type || AV_SERVICE,
        'GetTransportInfo',
        { InstanceID: 0 },
        { timeout: 4000, log: this.log },
      );
      out.transport = extractTag(info, 'CurrentTransportState') || 'UNKNOWN';
    } catch (err) {
      this.log.debug('GetTransportInfo 失败', err.message);
    }
    try {
      const pos = await invoke(
        av.url,
        av.type || AV_SERVICE,
        'GetPositionInfo',
        { InstanceID: 0 },
        { timeout: 4000, log: this.log },
      );
      out.position = parseTimeToSeconds(extractTag(pos, 'RelTime'));
      out.duration = parseTimeToSeconds(extractTag(pos, 'TrackDuration'));
      out.currentUrl = extractTag(pos, 'TrackURI');
    } catch (err) {
      this.log.debug('GetPositionInfo 失败', err.message);
    }
    const rc = this.#rc(device);
    if (rc) {
      try {
        const vol = await invoke(
          rc.url,
          rc.type || RC_SERVICE,
          'GetVolume',
          { InstanceID: 0, Channel: 'Master' },
          { timeout: 4000, log: this.log },
        );
        const value = Number.parseInt(extractTag(vol, 'CurrentVolume'), 10);
        out.volume = Number.isFinite(value) ? value : null;
      } catch (err) {
        this.log.debug('GetVolume 失败', err.message);
      }
    }
    return out;
  }
}

export default DlnaProvider;
