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
  version: '1.0.0',

  /** 投屏服务端口 */
  port: int(process.env.CAST_PORT, 7024),

  /** 对外可达地址（不给就根据请求头推导） */
  publicBase: (process.env.CAST_PUBLIC_BASE || '').trim().replace(/\/+$/, ''),

  /** 中转签名密钥 */
  secret: process.env.CAST_SECRET || '',

  /** 中转链接有效期（秒） */
  tokenTtl: int(process.env.CAST_TOKEN_TTL, 12 * 3600),

  /** 中转拉流默认头 */
  userAgent:
    process.env.CAST_USER_AGENT ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  referer: (process.env.CAST_REFERER || '').trim(),

  /** 是否启用 SSDP 组播搜索（false 时只用 CAST_SEED_DEVICES） */
  ssdpEnabled: bool(process.env.CAST_SSDP, true),

  /** 手动指定/兜底的设备描述地址 */
  seedDevices: (process.env.CAST_SEED_DEVICES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  /** 设备发现超时（毫秒） */
  discoveryTimeout: int(process.env.CAST_DISCOVERY_TIMEOUT, 3200),
  /** 设备列表缓存时间（毫秒） */
  discoveryCache: int(process.env.CAST_DISCOVERY_CACHE, 5000),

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
