package com.einsphoton.omniboxcast.cast

data class DlnaService(
    val type: String,
    val controlUrl: String,
)

data class DlnaDevice(
    val id: String,
    val name: String,
    val model: String,
    val manufacturer: String,
    val location: String,
    val deviceType: String,
    val avTransport: DlnaService?,
    val renderingControl: DlnaService?,
    val connectionManager: DlnaService?,
)

data class SsdpResponse(
    val location: String,
    val st: String,
    val usn: String,
    val server: String,
    val ip: String,
)

data class DeviceInfo(
    val id: String,
    val name: String,
    val model: String,
    val manufacturer: String,
    val supportsVolume: Boolean,
)

data class ProbeResult(
    val url: String,
    val finalUrl: String,
    val status: Int,
    val contentType: String,
    val hls: Boolean,
    val directOk: Boolean,
    val needHeaders: Boolean,
    val reason: String,
)

data class CastPlanResult(
    val mode: String,
    val reason: String,
    val label: String,
    val hint: String,
)

object CastMode {
    const val SOURCE = "source"
    const val RELAY = "relay"
    const val REMUX = "remux"
}

object CastModeText {
    val LABEL = mapOf(
        CastMode.SOURCE to "直连源站",
        CastMode.RELAY to "服务端中转",
        CastMode.REMUX to "兼容转封装",
    )

    val HINT = mapOf(
        CastMode.SOURCE to "电视直接从片源下载，不经过投屏服务",
        CastMode.RELAY to "电视从投屏服务取流，源站有防盗链时才会用到",
        CastMode.REMUX to "服务端把 HLS 转成 MPEG-TS，给不认 m3u8 的老电视",
    )

    fun label(mode: String): String = LABEL[mode] ?: mode
}
