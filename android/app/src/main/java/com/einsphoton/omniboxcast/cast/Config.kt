package com.einsphoton.omniboxcast.cast

/**
 * 运行时配置。默认值与 Docker 版 src/config.mjs 保持一致，Android 上通过设置页覆盖。
 *
 * 注意：remux（ffmpeg 转封装）在 Android 版不可用，内容仍可按直连 / 中转两种方式投屏。
 */
data class CastConfig(
    val version: String = "1.0.0",
    val port: Int = 7024,
    val secret: String = "",
    val tokenTtlSeconds: Long = 12 * 3600,

    val userAgent: String =
        "Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
    val referer: String = "",

    /** 优先让电视直连源站（服务端不转发流量） */
    val preferDirect: Boolean = true,
    /** 直连没开播时自动退回中转 */
    val autoFallback: Boolean = true,
    val fallbackDelayMs: Long = 8_000,
    val fallbackChecks: Int = 2,

    val probeTimeoutMs: Int = 4_500,
    val probeCacheMs: Long = 120_000,
    /** 127.0.0.1 这类地址电视访问不到，探测时直接判定不可直连 */
    val probeLoopback: Boolean = true,
    val tvUserAgent: String =
        "Mozilla/5.0 (Linux; Android 9; BRAVIA 4K GB) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/86.0.4240.198 Safari/537.36",

    val ssdpEnabled: Boolean = true,
    val ssdpAll: Boolean = false,
    /** 手动指定/兜底的设备描述地址（SSDP 搜不到时用） */
    val seedDevices: List<String> = emptyList(),
    val discoveryTimeoutMs: Int = 5_000,
    val discoveryCacheMs: Long = 5_000,

    /** SSDP 被路由器/盒子驱动挡掉时，按 /24 扫常见 UPnP 端口兜底 */
    val lanScan: Boolean = true,
    val lanScanPorts: List<Int> = listOf(39520, 49152, 49153, 49154, 9197, 8080),
    val lanScanTimeoutMs: Int = 450,
    val lanScanConcurrency: Int = 48,

    /** Android 版没有 ffmpeg */
    val remux: Boolean = false,

    val maxRedirects: Int = 5,
    val debug: Boolean = false,
)

data class CastContext(
    val rawUrl: String,
    val headers: Map<String, String>,
    val title: String,
    val base: String,
    val allowRemux: Boolean,
    val hls: Boolean,
    val contentType: String,
)

data class FallbackInfo(
    val from: String,
    val reason: String,
    val at: String,
)

data class Session(
    val id: String,
    val deviceId: String,
    val deviceName: String,
    val deviceModel: String,
    val mode: String,
    val modeLabel: String,
    val reason: String,
    val direct: Boolean,
    val seekable: Boolean,
    val title: String,
    val originUrl: String,
    val targetUrl: String,
    val mime: String,
    val fallback: FallbackInfo?,
    val startedAt: String,
)

data class DlnaStatus(
    val transport: String = "UNKNOWN",
    val position: Double = 0.0,
    val duration: Double = 0.0,
    val volume: Int? = null,
    val currentUrl: String = "",
)
