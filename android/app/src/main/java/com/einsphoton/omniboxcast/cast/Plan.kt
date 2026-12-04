package com.einsphoton.omniboxcast.cast

/**
 * 投屏模式决策（纯函数，方便单测），逻辑与 Docker 版 src/cast-plan.mjs 一致。
 *
 * source —— 电视直接 GET 源站，服务端只下发地址，速度最快
 * relay  —— 服务端代取再转发，源站防盗链时兜底
 * remux  —— ffmpeg 把 HLS 转 MPEG-TS（Android 版暂不支持，remuxAvailable 恒为 false）
 */
object CastPlan {

    fun plan(
        requested: String = "auto",
        preferDirect: Boolean = true,
        allowRemux: Boolean = true,
        remuxAvailable: Boolean = false,
        hls: Boolean = false,
        probe: ProbeResult? = null,
        deviceSupportsHls: Boolean? = null,
    ): CastPlanResult {
        val want = requested.lowercase()
        if (want == CastMode.SOURCE) return result(CastMode.SOURCE, "手动选择直连源站")
        if (want == CastMode.RELAY) return result(CastMode.RELAY, "手动选择服务端中转")
        if (want == CastMode.REMUX) return result(CastMode.REMUX, "手动选择兼容转封装")

        if (!preferDirect) {
            if (hls && allowRemux && remuxAvailable) return result(CastMode.REMUX, "已关闭直连，HLS 转封装")
            return result(CastMode.RELAY, "已关闭直连，服务端中转")
        }

        if (probe != null && probe.directOk) {
            if (hls && deviceSupportsHls == false) {
                if (allowRemux && remuxAvailable) return result(CastMode.REMUX, "电视不支持 HLS，转封装为 MPEG-TS")
                return result(CastMode.RELAY, "电视不支持 HLS，改用服务端中转")
            }
            return result(CastMode.SOURCE, probe.reason.ifBlank { "源站可直连，电视自己下载" })
        }

        val why = probe?.reason?.takeIf { it.isNotBlank() } ?: "没有探测到可直连的源站"
        if (hls && allowRemux && remuxAvailable) return result(CastMode.REMUX, why)
        return result(CastMode.RELAY, why)
    }

    private fun result(mode: String, reason: String) = CastPlanResult(
        mode = mode,
        reason = reason,
        label = CastModeText.label(mode),
        hint = CastModeText.HINT[mode] ?: "",
    )
}
