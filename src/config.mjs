/**
 * 运行时配置，全部来自环境变量，给 Docker 部署留足口子。
 *
 * 关键变量：
 *   CAST_PORT            投屏服务监听端口（默认 7024，需要和宿主机映射一致）
 *   CAST_PUBLIC_BASE     电视能访问到的投屏服务地址，例如 http://192.168.1.10:7024
 *                        默认按请求里的 Host 头自动推导，一般不用填
 *   CAST_SECRET          中转链接的签名密钥，默认每次启动随机
 *   CAST_SEED_DEVICES    手动指定设备描述地址（逗号分隔），SSDP 搜不到时兜底
 *   CAST_USER_AGENT      中转拉流时使用的 UA
 *   CAST_REFERER         中转拉流时使用的 Referer（不填则用源站根域）
 *   CAST_PREFER_DIRECT   1/0，优先让电视直连源站（默认 1，速度最快）
 *   CAST_AUTO_FALLBACK   1/0，直连没开播时自动退回中转（默认 1）
 *   CAST_PROBE_TIMEOUT   直连探测超时（毫秒，默认 4500）
 *   CAST_TV_UA           探测直连时伪装成电视的 UA
 *   CAST_REMUX           1/0，是否启用 ffmpeg 兼容模式（默认自动探测 ffmpeg）
 *   CAST_FFMPEG          ffmpeg 可执行文件路径
 *   CAST_DEBUG           1 时开启 debug 日志
 */

const bool = (v, dflt = false) => {
  if (v === undefined || v === null || v === '') return dflt;
  return /^(1|true|yes|on)$/i.test(String(v).trim());
};

const int = (v, dflt) => {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : dflt;
};

export const config = {
  version: '1.3.3',

  /** 投屏服务端口 */
  port: int(process.env.CAST_PORT, 7024),

  /** 对外可达地址（不给就根据请求头推导） */
  publicBase: (process.env.CAST_PUBLIC_BASE || '').trim().replace(/\/+$/, ''),

  /** 中转签名密钥 */
  secret: process.env.CAST_SECRET || '',

  /** 前端静态文件目录（默认用仓库里的 web/；补丁模式下由 boot 指向补丁目录） */
  webDir: (process.env.CAST_WEB_DIR || '').trim(),

  /** 中转链接有效期（秒） */
  tokenTtl: int(process.env.CAST_TOKEN_TTL, 12 * 3600),

  /** 中转拉流默认头 */
  userAgent:
    process.env.CAST_USER_AGENT ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  referer: (process.env.CAST_REFERER || '').trim(),

  /**
   * 投屏策略：默认让电视直连源站，服务端只下发地址、不转发流量。
   * 源站防盗链/回环地址等直连不了的情况，会自动退回中转。
   */
  preferDirect: bool(process.env.CAST_PREFER_DIRECT, true),
  /** 直连投出去但电视迟迟没开播时，自动改走中转 */
  autoFallback: bool(process.env.CAST_AUTO_FALLBACK, true),
  /** 第一次检查的等待时间（毫秒），之后每次再等这么久 */
  fallbackDelay: int(process.env.CAST_FALLBACK_DELAY, 8000),
  /** 最多检查几次不播就退回中转 */
  fallbackChecks: int(process.env.CAST_FALLBACK_CHECKS, 2),

  /** 直连探测：超时与结果缓存（毫秒） */
  probeTimeout: int(process.env.CAST_PROBE_TIMEOUT, 4500),
  probeCache: int(process.env.CAST_PROBE_CACHE, 120_000),
  /**
   * 127.0.0.1 / localhost 这类地址电视访问不到，探测时直接判定不能直连。
   * 只有本机联调/自动化测试才需要关掉（CAST_PROBE_LOOPBACK=0）。
   */
  probeLoopback: bool(process.env.CAST_PROBE_LOOPBACK, true),
  /** 探测直连时用的 UA —— 假装是电视，才问得出电视的真实待遇 */
  tvUserAgent:
    process.env.CAST_TV_UA ||
    'Mozilla/5.0 (Linux; Android 9; BRAVIA 4K GB) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/86.0.4240.198 Safari/537.36',

  /** 是否启用 SSDP 组播搜索（false 时只用 CAST_SEED_DEVICES） */
  ssdpEnabled: bool(process.env.CAST_SSDP, true),
  /** 多网卡时指定组播出口地址，例如 192.168.1.10 */
  ssdpInterface: (process.env.CAST_SSDP_INTERFACE || '').trim(),
  /** 额外发送 ssdp:all（能发现更多设备，但也会收到路由器等噪音） */
  ssdpAll: bool(process.env.CAST_SSDP_ALL, false),

  /** 手动指定/兜底的设备描述地址 */
  seedDevices: (process.env.CAST_SEED_DEVICES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  /** 手动添加的设备持久化文件（重启后自动恢复） */
  deviceFile: process.env.CAST_DEVICE_FILE || '/app/data/cast-devices.json',

  /** 设备发现超时（毫秒） */
  discoveryTimeout: int(process.env.CAST_DISCOVERY_TIMEOUT, 5000),
  /** 设备列表缓存时间（毫秒） */
  discoveryCache: int(process.env.CAST_DISCOVERY_CACHE, 5000),

  /**
   * Docker bridge 会挡掉 SSDP 组播，这时按网页访问的局域网网段做 TCP 端口扫描兜底，
   * 找到开放端口的 IP 后拉 /description.xml。默认端口覆盖腾讯极光/常见 DLNA。
   */
  lanScanEnabled: bool(process.env.CAST_LAN_SCAN, true),
  lanScanPorts: (() => {
    const ports = (process.env.CAST_LAN_SCAN_PORTS || '39520,49152,49153,49154,9197,8080')
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0 && n < 65536);
    return ports.length ? ports : [39520, 49152, 49153, 49154, 9197, 8080];
  })(),
  lanScanTimeout: int(process.env.CAST_LAN_SCAN_TIMEOUT, 500),
  lanScanConcurrency: int(process.env.CAST_LAN_SCAN_CONCURRENCY, 48),

  /** ffmpeg */
  remuxEnabled: bool(process.env.CAST_REMUX, true),
  ffmpegPath: process.env.CAST_FFMPEG || 'ffmpeg',

  /** 单条中转响应最大重定向次数 */
  maxRedirects: 5,

  /** 日志 */
  debug: bool(process.env.CAST_DEBUG, false),

  /** 上游 OmniBox 地址（仅用于健康检查展示） */
  upstream: process.env.CAST_UPSTREAM || 'http://127.0.0.1:7023',
};

export default config;
