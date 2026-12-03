/**
 * 投屏模式决策（纯函数，方便单测）。
 *
 * 三种模式：
 *   source —— 电视直接 GET 源站，服务端只下发地址。带宽走「源站 -> 电视」，
 *             服务端不转发数据，是最快、也最不容易成为瓶颈的方式。默认首选。
 *   relay  —— 投屏服务代取源站再转发给电视。只在直连不可行时使用：
 *             源站要 Referer/Cookie、地址是容器内回环、分片单独签名等。
 *   remux  —— relay 的基础上再用 ffmpeg 把 HLS 转封装成 MPEG-TS，
 *             给不认 m3u8 的老电视兜底（CPU 几乎无感，画质无损）。
 */

export const CAST_MODE = {
  SOURCE: 'source',
  RELAY: 'relay',
  REMUX: 'remux',
};

export const CAST_MODE_LABEL = {
  source: '直连源站',
  relay: '服务端中转',
  remux: '兼容转封装',
};

export const CAST_MODE_HINT = {
  source: '电视直接从片源下载，不经过投屏服务',
  relay: '电视从投屏服务取流，源站有防盗链时才会用到',
  remux: '服务端把 HLS 转成 MPEG-TS，给不认 m3u8 的老电视',
};

export function modeLabel(mode) {
  return CAST_MODE_LABEL[String(mode || '')] || String(mode || '');
}

/**
 * @param {object} opts
 * @param {string} [opts.requested='auto']  auto / source / relay / remux
 * @param {boolean} [opts.preferDirect=true] 用户是否勾选「优先直连源站」
 * @param {boolean} [opts.allowRemux=true]  是否允许 ffmpeg 兼容模式
 * @param {boolean} [opts.remuxAvailable=false] 容器里是否真的有 ffmpeg
 * @param {boolean} [opts.hls=false] 源是不是 HLS
 * @param {object|null} [opts.probe] SourceProbe.inspect 的结果
 * @param {boolean|null} [opts.deviceSupportsHls=null] 电视 SinkProtocolInfo 是否声明支持 HLS（null=未知）
 * @returns {{mode:string, reason:string, label:string, hint:string}}
 */
export function planCast({
  requested = 'auto',
  preferDirect = true,
  allowRemux = true,
  remuxAvailable = false,
  hls = false,
  probe = null,
  deviceSupportsHls = null,
} = {}) {
  const want = String(requested || 'auto').toLowerCase();
  if (want === CAST_MODE.SOURCE) return withLabel(CAST_MODE.SOURCE, '手动选择直连源站');
  if (want === CAST_MODE.RELAY) return withLabel(CAST_MODE.RELAY, '手动选择服务端中转');
  if (want === CAST_MODE.REMUX) return withLabel(CAST_MODE.REMUX, '手动选择兼容转封装');

  // 用户明确关掉直连：按老逻辑走中转，HLS 能转封装就转封装
  if (!preferDirect) {
    if (hls && allowRemux && remuxAvailable) return withLabel(CAST_MODE.REMUX, '已关闭直连，HLS 转封装');
    return withLabel(CAST_MODE.RELAY, '已关闭直连，服务端中转');
  }

  if (probe && probe.directOk) {
    // 电视自己的 SinkProtocolInfo 明确说不支持 HLS，就别硬塞
    if (hls && deviceSupportsHls === false) {
      if (allowRemux && remuxAvailable) return withLabel(CAST_MODE.REMUX, '电视不支持 HLS，转封装为 MPEG-TS');
      return withLabel(CAST_MODE.RELAY, '电视不支持 HLS，改用服务端中转');
    }
    return withLabel(CAST_MODE.SOURCE, probe.reason || '源站可直连，电视自己下载');
  }

  const why = (probe && probe.reason) || '没有探测到可直连的源站';
  if (hls && allowRemux && remuxAvailable) return withLabel(CAST_MODE.REMUX, why);
  return withLabel(CAST_MODE.RELAY, why);
}

function withLabel(mode, reason) {
  return { mode, reason, label: modeLabel(mode), hint: CAST_MODE_HINT[mode] };
}

export default planCast;
