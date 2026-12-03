/**
 * 投屏服务（HTTP）：设备发现、发起投屏（直连优先，必要时中转/转封装）、播放控制、前端静态资源。
 *
 * 端口默认 7024，和上游 OmniBox（7023）分开互不打扰：
 *   7023 -> OmniBox 本体（Go）
 *   7024 -> 本服务（Node）
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from './config.mjs';
import { log as rootLog } from './log.mjs';
import { randomId, readJsonBody, sendJson, pathHint, sleep } from './util.mjs';
import { Relay } from './relay.mjs';
import { DlnaProvider } from './dlna/index.mjs';
import { lanPrefixFromBase } from './dlna/scan.mjs';
import { loadManualDevices, saveManualDevice } from './manual-devices.mjs';
import { Remuxer } from './remux.mjs';
import { SourceProbe } from './source-probe.mjs';
import { planCast, CAST_MODE, CAST_MODE_HINT, modeLabel } from './cast-plan.mjs';

const WEB_DIR = config.webDir
  ? pathToFileURL(`${config.webDir.replace(/[\\/]+$/, '')}/`)
  : new URL('../web/', import.meta.url);
const log = rootLog.child('[server]');

/** 当前投屏会话（同一时间只保留一个） */
let session = null;

const relay = new Relay({
  secret: config.secret,
  ttl: config.tokenTtl,
  userAgent: config.userAgent,
  referer: config.referer,
  log,
});

const dlna = new DlnaProvider({ config, log });
const remuxer = new Remuxer({ config, log });
const probe = new SourceProbe({ config, log });

/** 最近一次投屏的上下文：自动退回中转、手动切换都要用 */
let castContext = null;
/** 直连启动后的「到底播没播」检查定时器 */
let fallbackTimer = null;

const MIME_BY_EXT = [
  [/\.m3u8?$/i, 'application/vnd.apple.mpegurl'],
  [/\.mp4$/i, 'video/mp4'],
  [/\.m4v$/i, 'video/mp4'],
  [/\.webm$/i, 'video/webm'],
  [/\.mkv$/i, 'video/x-matroska'],
  [/\.flv$/i, 'video/x-flv'],
  [/\.ts$/i, 'video/mp2t'],
  [/\.mov$/i, 'video/quicktime'],
  [/\.mp3$/i, 'audio/mpeg'],
  [/\.aac$/i, 'audio/aac'],
];

export function guessMime(url) {
  let pathname = String(url);
  try {
    pathname = new URL(url).pathname;
  } catch {}
  for (const [re, mime] of MIME_BY_EXT) if (re.test(pathname)) return mime;
  return 'video/mp4';
}

const EXT_BY_MIME = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'video/mp2t': '.ts',
  'application/vnd.apple.mpegurl': '.m3u8',
  'audio/mpeg': '.mp3',
  'audio/aac': '.aac',
};

/**
 * 给没有扩展名的地址补一个，部分电视只看 URL 尾巴判断容器格式。
 * 例如 CDN 的 /stream/abc123 会变成 abc123.mp4。
 */
export function ensureExtension(name, mime) {
  if (/\.[a-z0-9]{1,5}$/i.test(name)) return name;
  return `${name}${EXT_BY_MIME[String(mime).toLowerCase()] || '.mp4'}`;
}

function isPlaylist(url) {
  try {
    return /\.m3u8?$/i.test(new URL(url).pathname);
  } catch {
    return /\.m3u8?$/i.test(String(url));
  }
}

function publicBaseFor(req) {
  if (config.publicBase) return config.publicBase;
  const proto =
    String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim() || (req.socket.encrypted ? 'https' : 'http');
  const host =
    String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim() ||
    `127.0.0.1:${config.port}`;
  return `${proto}://${host}`;
}

function cors(res) {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
  res.setHeader('access-control-allow-headers', 'content-type,range');
  res.setHeader('access-control-expose-headers', 'content-range,content-length');
}

function devicePublic(d) {
  return {
    id: d.id,
    name: d.name,
    protocol: d.protocol,
    model: d.model,
    manufacturer: d.manufacturer,
    supportsVolume: Boolean(d.services?.renderingControl),
  };
}

async function handleHealth(req, res, base) {
  sendJson(res, 200, {
    ok: true,
    name: 'omnibox-cast',
    version: config.version,
    port: config.port,
    base,
    capabilities: {
      dlna: true,
      remux: remuxer.available,
      lanScan: config.lanScanEnabled,
      // 支持电视直连源站（服务端不转发流量）
      direct: true,
      probe: true,
    },
    defaults: {
      userAgent: config.userAgent,
      referer: config.referer,
      preferDirect: config.preferDirect,
      autoFallback: config.autoFallback,
    },
  });
}

async function handleDevices(req, res, url, base) {
  const refresh = url.searchParams.get('refresh') === '1';
  // 用 localhost 打开网页时，前端会通过 WebRTC 探测本机局域网 IP 并带过来
  const requestedLanBase = url.searchParams.get('lanBase') || '';
  const lanBase = requestedLanBase && lanPrefixFromBase(requestedLanBase) ? requestedLanBase : base;
  const devices = await dlna.discover({ refresh, lanBase });
  sendJson(res, 200, { ok: true, devices: dlna.publicList(), count: devices.length, lanBase });
}

function descriptionCandidates(address) {
  const text = String(address || '').trim();
  if (!text) return [];
  if (/^https?:\/\//i.test(text)) return [text];

  const paths = ['/description.xml', '/rootDesc.xml'];
  const withPort = text.match(/^(\d{1,3}(?:\.\d{1,3}){3}):(\d+)$/);
  if (withPort) return paths.map((path) => `http://${withPort[1]}:${withPort[2]}${path}`);

  const ipOnly = text.match(/^(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (ipOnly) {
    const ports = config.lanScanPorts.slice(0, 6);
    return ports.flatMap((port) => paths.map((path) => `http://${ipOnly[1]}:${port}${path}`));
  }

  return [];
}

async function handleAddDevice(req, res) {
  const body = await readJsonBody(req);
  const address = String(body.address || '').trim();
  const candidates = descriptionCandidates(address);
  if (!candidates.length) {
    sendJson(res, 400, {
      ok: false,
      error: '请输入投影仪 IP / IP:端口 / 描述地址，例如 192.168.1.20 或 http://192.168.1.20:49152/description.xml',
    });
    return;
  }

  const added = [];
  let foundUrl = '';
  for (const url of candidates) {
    try {
      const list = await dlna.addByDescription(url);
      if (list.length) {
        added.push(...list);
        foundUrl = url;
        break;
      }
    } catch (err) {
      log.debug('手动添加设备失败', url, err.message);
    }
  }

  if (!added.length) {
    sendJson(res, 404, { ok: false, error: '没有找到可投屏的 DLNA 设备，请确认 IP、端口和电视/投影仪的 DLNA 开关' });
    return;
  }
  if (foundUrl) {
    if (!config.seedDevices.includes(foundUrl)) config.seedDevices.push(foundUrl);
    const list = await saveManualDevice(config.deviceFile, foundUrl);
    log.info(`手动添加设备 ${added.map((d) => d.name).join(' / ')}，已持久化 ${list.length} 台`);
  }
  sendJson(res, 200, { ok: true, devices: added.map(devicePublic) });
}

const CAST_MODES = new Set(['auto', CAST_MODE.SOURCE, CAST_MODE.RELAY, CAST_MODE.REMUX]);

/** 源站真实的内容类型：优先用探测结果，其次按扩展名猜 */
function effectiveMime(url, { hls = false, contentType = '' } = {}) {
  if (hls) return 'application/vnd.apple.mpegurl';
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (/^(video|audio)\//.test(ct)) return ct;
  return guessMime(url);
}

/** 直连不行时的兜底：HLS 能转封装就转封装，否则中转 */
function fallbackPlan(ctx, reason) {
  const mode = ctx.hls && ctx.allowRemux && remuxer.available ? CAST_MODE.REMUX : CAST_MODE.RELAY;
  return { mode, reason, label: modeLabel(mode), hint: CAST_MODE_HINT[mode] };
}

/**
 * 真正发起一次投屏。
 *
 * 直连模式下 targetUrl 就是源站地址本身，电视自己下载，服务端完全不碰数据流。
 */
async function startCast(device, ctx, plan, { fallback = null } = {}) {
  clearTimeout(fallbackTimer);
  fallbackTimer = null;

  const { rawUrl, headers, title } = ctx;
  const mime =
    plan.mode === CAST_MODE.REMUX
      ? 'video/mpeg'
      : effectiveMime(rawUrl, { hls: ctx.hls, contentType: ctx.contentType });

  let targetUrl = rawUrl;
  if (plan.mode !== CAST_MODE.SOURCE) {
    const token = relay.tokenFor(rawUrl, headers);
    // 地址尾巴带扩展名，部分电视靠它判断容器格式
    const hint = plan.mode === CAST_MODE.REMUX ? 'stream.ts' : ensureExtension(pathHint(rawUrl), mime);
    targetUrl = plan.mode === CAST_MODE.REMUX ? `${ctx.base}/ts/${token}/${hint}` : `${ctx.base}/r/${token}/${hint}`;
  }

  // 换设备时先把上一台停掉，避免两台电视同时响
  if (session && session.deviceId !== device.id) {
    const previous = dlna.get(session.deviceId);
    if (previous) await dlna.stop(previous).catch((err) => log.debug('停止旧会话失败', err.message));
  }

  const started = Date.now();
  await dlna.play(device, { url: targetUrl, mime, title });

  session = {
    id: randomId(6),
    deviceId: device.id,
    deviceName: device.name,
    deviceModel: device.model,
    mode: plan.mode,
    modeLabel: modeLabel(plan.mode),
    reason: plan.reason,
    direct: plan.mode === CAST_MODE.SOURCE,
    seekable: plan.mode !== CAST_MODE.REMUX,
    title,
    originUrl: rawUrl,
    targetUrl,
    mime,
    fallback,
    startedAt: new Date().toISOString(),
  };
  castContext = ctx;
  log.info(
    `投屏成功 -> ${device.name}`,
    `mode=${plan.mode} ${plan.reason}`,
    `${Date.now() - started}ms`,
    targetUrl.slice(0, 100),
  );
  if (plan.mode === CAST_MODE.SOURCE) scheduleDirectCheck(session.id);
  return session;
}

/**
 * 直连投出去不代表电视真的播起来了（老电视不认 HLS、源站限速、IP 不通都会静默失败）。
 * 隔几秒查一次状态，只要还是 STOPPED / NO_MEDIA_PRESENT 就自动退回中转。
 * 正在播放 / 正在缓冲的电视不会被打扰。
 */
function scheduleDirectCheck(sessionId, attempt = 1) {
  if (!config.autoFallback) return;
  clearTimeout(fallbackTimer);
  fallbackTimer = setTimeout(async () => {
    fallbackTimer = null;
    if (!session || session.id !== sessionId || session.mode !== CAST_MODE.SOURCE) return;
    const device = dlna.get(session.deviceId);
    const ctx = castContext;
    if (!device || !ctx) return;

    let transport = 'UNKNOWN';
    try {
      transport = String((await dlna.status(device)).transport || 'UNKNOWN');
    } catch (err) {
      log.debug('直连状态检查失败', err.message);
      return;
    }

    if (!/^(STOPPED|NO_MEDIA_PRESENT)$/.test(transport)) return;
    if (attempt < config.fallbackChecks) {
      scheduleDirectCheck(sessionId, attempt + 1);
      return;
    }

    log.warn(`「${device.name}」直连 ${attempt} 次检查都没开播，自动改用中转`);
    try {
      await sleep(300); // 让电视从 STOPPED 回到可再次 SetAVTransportURI
      const plan = fallbackPlan(ctx, '直连没有开播，已自动改用中转');
      await startCast(device, ctx, plan, {
        fallback: { from: CAST_MODE.SOURCE, reason: plan.reason, at: new Date().toISOString() },
      });
    } catch (err) {
      log.warn('自动退回中转失败', err.message);
    }
  }, config.fallbackDelay);
  fallbackTimer.unref?.();
}

async function handleCast(req, res, base) {
  const body = await readJsonBody(req);
  const deviceId = String(body.deviceId || '');
  const rawUrl = String(body.url || '').trim();
  const title = String(body.title || 'OmniBox').slice(0, 200);
  let mode = String(body.mode || 'auto').toLowerCase();
  // 兼容旧前端：以前的 'direct' 指「中转但不转封装」
  if (mode === 'direct') mode = CAST_MODE.RELAY;
  const headers = body.headers && typeof body.headers === 'object' ? body.headers : {};
  const preferDirect = body.preferDirect === undefined ? config.preferDirect : Boolean(body.preferDirect);
  const allowRemux = body.allowRemux === undefined ? true : Boolean(body.allowRemux);

  if (!/^https?:\/\//i.test(rawUrl)) {
    sendJson(res, 400, { ok: false, error: '播放地址无效，只支持 http(s) 链接' });
    return;
  }
  if (!deviceId) {
    sendJson(res, 400, { ok: false, error: '缺少投屏设备' });
    return;
  }
  if (!CAST_MODES.has(mode)) {
    sendJson(res, 400, { ok: false, error: `未知投屏模式: ${mode}` });
    return;
  }

  let device = dlna.get(deviceId);
  if (!device) {
    await dlna.discover({ refresh: true });
    device = dlna.get(deviceId);
  }
  if (!device) {
    sendJson(res, 404, { ok: false, error: '设备已离线，请重新搜索' });
    return;
  }

  // 只有「自动 + 允许直连」才值得花几百毫秒探测；手动模式按用户说的来
  const probeResult = mode === 'auto' && preferDirect ? await probe.inspect(rawUrl, { headers }) : null;
  const hls = probeResult ? probeResult.hls : isPlaylist(rawUrl);

  // 直连前多问一句：电视自己认不认 HLS（拿不到能力就当它认，别误降级）
  const deviceSupportsHls =
    probeResult?.directOk && hls ? await dlna.supportsHls(device).catch(() => null) : null;

  const plan = planCast({
    requested: mode,
    preferDirect,
    allowRemux,
    remuxAvailable: remuxer.available,
    hls,
    probe: probeResult,
    deviceSupportsHls,
  });

  if (plan.mode === CAST_MODE.REMUX && !remuxer.available) {
    sendJson(res, 400, { ok: false, error: '兼容模式需要容器内安装 ffmpeg（请使用完整版镜像）' });
    return;
  }

  const ctx = { rawUrl, headers, title, base, allowRemux, hls, contentType: probeResult?.contentType || '' };

  try {
    let created;
    try {
      created = await startCast(device, ctx, plan);
    } catch (err) {
      // 直连被电视直接拒绝（不认容器 / 地址解析不了）：立刻退回中转，别让用户再点一次
      if (plan.mode !== CAST_MODE.SOURCE) throw err;
      log.warn('直连被设备拒绝，改用中转重试', device.name, err.message);
      const retry = fallbackPlan(ctx, `直连失败（${err.message}），已改用中转`);
      created = await startCast(device, ctx, retry, {
        fallback: { from: CAST_MODE.SOURCE, reason: retry.reason, at: new Date().toISOString() },
      });
    }
    sendJson(res, 200, { ok: true, session: created, note: session.reason });
  } catch (err) {
    log.warn('发起投屏失败', device.name, err.message);
    sendJson(res, 502, { ok: false, error: `投屏失败：${err.message}` });
  }
}

async function sessionSnapshot() {
  if (!session) return null;
  const snapshot = {
    ...session,
    transport: 'UNKNOWN',
    position: 0,
    duration: 0,
    volume: null,
    online: true,
    supportsVolume: false,
  };
  const device = dlna.get(session.deviceId);
  if (!device) {
    snapshot.online = false;
    return snapshot;
  }
  snapshot.supportsVolume = Boolean(device.services?.renderingControl);
  try {
    const status = await dlna.status(device);
    snapshot.transport = status.transport;
    snapshot.position = status.position;
    snapshot.duration = status.duration;
    snapshot.volume = status.volume;
  } catch (err) {
    snapshot.online = false;
    snapshot.error = err.message;
  }
  return snapshot;
}

async function handleControl(req, res) {
  const body = await readJsonBody(req);
  const action = String(body.action || '');
  if (!session) {
    sendJson(res, 409, { ok: false, error: '当前没有投屏会话' });
    return;
  }
  const device = dlna.get(session.deviceId);
  if (!device) {
    sendJson(res, 404, { ok: false, error: '投屏设备已离线' });
    return;
  }

  try {
    switch (action) {
      case 'play':
        await dlna.resume(device);
        break;
      case 'pause':
        await dlna.pause(device);
        break;
      case 'stop':
        await dlna.stop(device);
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
        session = null;
        castContext = null;
        break;
      case 'fallback': {
        // 直连在电视上表现不好时，一键改走中转（不重新选设备/地址）
        if (!castContext) {
          sendJson(res, 409, { ok: false, error: '缺少投屏上下文，请重新投屏' });
          return;
        }
        const plan = fallbackPlan(castContext, '已手动切换到服务端中转');
        await startCast(device, castContext, plan, {
          fallback: { from: session.mode, reason: plan.reason, at: new Date().toISOString() },
        });
        break;
      }
      case 'seek':
        if (!session.seekable) {
          sendJson(res, 400, { ok: false, error: '兼容模式下不支持拖动进度（转封装为单流）' });
          return;
        }
        await dlna.seek(device, Number(body.value) || 0);
        break;
      case 'volume':
        await dlna.setVolume(device, Number(body.value) || 0);
        break;
      default:
        sendJson(res, 400, { ok: false, error: `未知操作: ${action}` });
        return;
    }
  } catch (err) {
    log.warn('控制失败', action, err.message);
    sendJson(res, 502, { ok: false, error: err.message });
    return;
  }
  sendJson(res, 200, { ok: true, session: await sessionSnapshot() });
}

async function serveStatic(req, res, name) {
  const map = { 'cast.js': 'cast.js', 'cast.css': 'cast.css' };
  const file = map[name];
  if (!file) {
    res.writeHead(404);
    res.end();
    return;
  }
  try {
    const data = await readFile(fileURLToPath(new URL(file, WEB_DIR)));
    res.writeHead(200, {
      'content-type': file.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
      'content-length': data.length,
      'cache-control': 'no-cache',
      'access-control-allow-origin': '*',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (err) {
    log.error('静态资源读取失败', file, err.message);
    res.writeHead(500);
    res.end();
  }
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  const base = publicBaseFor(req);
  const segments = url.pathname.split('/').filter(Boolean);

  try {
    // 中转：/r/<token>/<hint>
    if (segments[0] === 'r' && segments[1]) {
      await relay.handle(req, res, segments[1], base);
      return;
    }
    // 兼容模式：/ts/<token>/<hint>
    if (segments[0] === 'ts' && segments[1]) {
      const entry = relay.resolve(segments[1]);
      if (!entry) {
        res.writeHead(410, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('投屏链接已失效，请在网页上重新投屏。');
        return;
      }
      remuxer.stream(req, res, { url: entry.url, headers: entry.headers });
      return;
    }

    switch (url.pathname) {
      case '/health':
        await handleHealth(req, res, base);
        return;
      case '/api/devices':
        await handleDevices(req, res, url, base);
        return;
      case '/api/devices/add':
        if (req.method !== 'POST') break;
        await handleAddDevice(req, res);
        return;
      case '/api/cast':
        if (req.method !== 'POST') break;
        await handleCast(req, res, base);
        return;
      case '/api/session':
        sendJson(res, 200, { ok: true, session: await sessionSnapshot() });
        return;
      case '/api/control':
        if (req.method !== 'POST') break;
        await handleControl(req, res);
        return;
      case '/api/stop':
        if (req.method !== 'POST') break;
        if (session) {
          const device = dlna.get(session.deviceId);
          if (device) {
            await dlna.stop(device).catch((err) => log.debug('停止失败', err.message));
          }
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
          log.info('停止投屏', session.deviceName);
          session = null;
          castContext = null;
        }
        sendJson(res, 200, { ok: true, session: null });
        return;
      case '/cast.js':
        await serveStatic(req, res, 'cast.js');
        return;
      case '/cast.css':
        await serveStatic(req, res, 'cast.css');
        return;
      case '/favicon.ico':
        res.writeHead(204);
        res.end();
        return;
      default:
        break;
    }

    sendJson(res, 404, { ok: false, error: 'not found' });
  } catch (err) {
    log.error('请求处理失败', req.method, url.pathname, err?.stack || err?.message);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'internal error' });
    else res.destroy();
  } finally {
    if (config.debug) log.debug(req.method, url.pathname, res.statusCode, `${Date.now() - started}ms`);
  }
});

server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

async function main({ port = config.port, host = '0.0.0.0' } = {}) {
  try {
    const manual = await loadManualDevices(config.deviceFile);
    if (manual.length) {
      config.seedDevices = [...new Set([...config.seedDevices, ...manual])];
      log.info(`已加载 ${manual.length} 台手动添加的设备`);
    }
  } catch (err) {
    log.warn('加载手动设备失败', err?.message);
  }

  await remuxer.probe();

  await new Promise((resolve) => server.listen(port, host, resolve));
  const actualPort = server.address()?.port ?? port;
  log.info(`投屏服务已启动 http://${host}:${actualPort}`);
  if (config.publicBase) log.info(`对外地址锁定为 ${config.publicBase}`);

  // 启动后先搜一轮，前端打开面板就能立刻看到设备
  dlna
    .discover({ refresh: true })
    .catch((err) => log.warn('初始设备搜索失败', err.message));
}

function shutdown(signal) {
  log.info(`收到 ${signal}，正在退出`);
  remuxer.disposeAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

if (process.argv[1] && process.argv[1].endsWith('server.mjs')) {
  main().catch((err) => {
    log.error('启动失败', err?.stack || err?.message);
    process.exit(1);
  });
}

export { server, main };
