package com.einsphoton.omniboxcast.cast

import java.util.concurrent.Callable
import java.util.concurrent.Executors

/**
 * DLNA 投屏：发现 + 播放控制。
 *
 * 典型流程：SetAVTransportURI -> Play，之后 Pause / Stop / Seek / GetPositionInfo / SetVolume。
 * 兼容性降级和 Docker 版 src/dlna/index.mjs 保持一致。
 */
class DlnaClient(
    private val config: CastConfig,
    private val logger: Logger,
) {
    private val devices = LinkedHashMap<String, DlnaDevice>()
    private val manualLocations = LinkedHashSet<String>()
    private var lastDiscoverAt = 0L
    private val sinkCache = HashMap<String, Pair<Long, Set<String>?>>()

    @Synchronized
    fun addManualLocation(location: String) {
        manualLocations.add(location)
    }

    @Synchronized
    fun manualLocationsSnapshot(): List<String> = manualLocations.toList()

    /**
     * 搜索局域网内的 DLNA 渲染设备。
     * @param refresh 强制重新搜索（忽略 5 秒缓存）
     * @param lanBase 网页拿到的局域网地址，SSDP 失败时用来推断 /24 网段
     */
    @Synchronized
    fun discover(
        refresh: Boolean = false,
        lanBase: String? = null,
        timeoutMs: Int = config.discoveryTimeoutMs,
    ): List<DlnaDevice> {
        val now = System.currentTimeMillis()
        if (!refresh && now - lastDiscoverAt < config.discoveryCacheMs && devices.isNotEmpty()) {
            return devices.values.toList()
        }

        val startedAt = System.currentTimeMillis()
        val responses = if (config.ssdpEnabled) {
            SsdpDiscovery(logger).discover(timeoutMs = timeoutMs, all = config.ssdpAll)
        } else {
            emptyList()
        }

        val locations = LinkedHashMap<String, SsdpResponse>()
        for (response in responses) locations[response.location] = response
        for (location in config.seedDevices) locations.putIfAbsent(location, SsdpResponse(location, "", "", "", ""))
        for (location in manualLocations) locations.putIfAbsent(location, SsdpResponse(location, "", "", "", ""))

        val keys = locations.keys.toList()
        val fetched = ArrayList<List<DlnaDevice>>(keys.size)
        if (keys.size <= 1) {
            for (key in keys) fetched.add(DeviceDescription.fetch(key, timeoutMs, logger))
        } else {
            val pool = Executors.newFixedThreadPool(minOf(8, keys.size))
            try {
                val futures = keys.map { key ->
                    pool.submit(Callable { DeviceDescription.fetch(key, timeoutMs, logger) })
                }
                for (future in futures) {
                    fetched.add(
                        try {
                            future.get()
                        } catch (e: Exception) {
                            logger.debug("设备描述获取失败: ${e.message}")
                            emptyList()
                        },
                    )
                }
            } finally {
                pool.shutdown()
            }
        }

        val next = LinkedHashMap<String, DlnaDevice>()
        for (list in fetched) {
            for (device in list) {
                if (device.avTransport == null) continue
                next[device.id] = device
            }
        }

        // 一次搜索漏掉不至于让列表闪没
        if (now - lastDiscoverAt < 60_000) {
            for ((id, device) in devices) if (!next.containsKey(id)) next[id] = device
        }

        val seedCount = config.seedDevices.size + manualLocations.size
        val prefix = LanScan.lanPrefixFromBase(lanBase ?: "")
        if (next.isEmpty() && config.lanScan && prefix.isNotEmpty() && seedCount == 0) {
            try {
                val scanned = LanScan.scan(
                    prefix = prefix,
                    ports = config.lanScanPorts,
                    timeoutMs = config.lanScanTimeoutMs,
                    concurrency = config.lanScanConcurrency,
                    logger = logger,
                )
                for (device in scanned) next[device.id] = device
            } catch (e: Exception) {
                logger.warn("局域网扫描失败: ${e.message}")
            }
        }

        devices.clear()
        devices.putAll(next)
        lastDiscoverAt = System.currentTimeMillis()
        logger.info("发现 ${devices.size} 个 DLNA 设备（${lastDiscoverAt - startedAt}ms）")
        return devices.values.toList()
    }

    /** 手动添加：直接拉一个设备描述地址，成功后并入设备列表 */
    @Synchronized
    fun addByDescription(location: String): List<DlnaDevice> {
        val list = DeviceDescription.fetch(location, 6_000, logger)
        val added = ArrayList<DlnaDevice>()
        for (device in list) {
            if (device.avTransport == null) continue
            devices[device.id] = device
            added.add(device)
        }
        if (added.isNotEmpty()) {
            manualLocations.add(location)
            lastDiscoverAt = System.currentTimeMillis()
        }
        return added
    }

    @Synchronized
    fun get(id: String): DlnaDevice? = devices[id]

    @Synchronized
    fun publicList(): List<DeviceInfo> = devices.values.map {
        DeviceInfo(
            id = it.id,
            name = it.name,
            model = it.model,
            manufacturer = it.manufacturer,
            supportsVolume = it.renderingControl != null,
        )
    }

    @Synchronized
    fun supportsHls(device: DlnaDevice): Boolean? = mimesSupportHls(sinkMimes(device))

    @Synchronized
    fun supportsMime(device: DlnaDevice, mime: String): Boolean? {
        val mimes = sinkMimes(device) ?: return null
        val want = mime.lowercase()
        if (want.isEmpty()) return null
        if (mimes.contains(want) || mimes.contains("*/*") || mimes.contains("video/*")) return true
        if (HLS_MIMES.contains(want)) {
            for (alias in HLS_MIMES) if (mimes.contains(alias)) return true
        }
        return false
    }

    private fun sinkMimes(device: DlnaDevice): Set<String>? {
        val cached = sinkCache[device.id]
        val now = System.currentTimeMillis()
        if (cached != null && now - cached.first < SINK_TTL_MS) return cached.second

        var mimes: Set<String>? = null
        val manager = device.connectionManager
        if (manager != null) {
            try {
                val xml = Soap.invoke(
                    manager.controlUrl,
                    manager.type.ifBlank { "urn:schemas-upnp-org:service:ConnectionManager:1" },
                    "GetProtocolInfo",
                    emptyMap(),
                    timeoutMs = 3_500,
                    logger = logger,
                )
                val parsed = parseSinkProtocolInfo(Xml.tag(xml, "SinkProtocolInfo"))
                if (parsed.isNotEmpty()) mimes = parsed
            } catch (e: Exception) {
                logger.debug("GetProtocolInfo 失败 ${device.name}: ${e.message}")
            }
        }
        sinkCache[device.id] = now to mimes
        return mimes
    }

    fun play(device: DlnaDevice, url: String, mime: String = "video/mp4", title: String = "OmniBox") {
        val av = device.avTransport ?: throw IllegalStateException("该设备不支持 AVTransport，无法投屏")
        val serviceType = av.type.ifBlank { AV_SERVICE }
        val metadata = buildDidlMetadata(title, url, mime)
        try {
            Soap.invoke(
                av.controlUrl,
                serviceType,
                "SetAVTransportURI",
                mapOf(
                    "InstanceID" to 0,
                    "CurrentURI" to url,
                    "CurrentURIMetaData" to metadata,
                ),
                timeoutMs = 6_000,
                logger = logger,
            )
        } catch (e: Exception) {
            logger.warn("带元数据设置失败，改用空元数据重试: ${e.message}")
            Soap.invoke(
                av.controlUrl,
                serviceType,
                "SetAVTransportURI",
                mapOf(
                    "InstanceID" to 0,
                    "CurrentURI" to url,
                    "CurrentURIMetaData" to "",
                ),
                timeoutMs = 6_000,
                logger = logger,
            )
        }
        startPlayback(device)
    }

    /**
     * 发 Play。部分电视在 SetAVTransportURI 后会自动开播，此时再发 Play 会返回 701
     * （Transition not available），查一次状态确实在播就算成功。
     */
    fun startPlayback(device: DlnaDevice) {
        val av = device.avTransport ?: throw IllegalStateException("该设备不支持 AVTransport，无法投屏")
        val serviceType = av.type.ifBlank { AV_SERVICE }
        try {
            Soap.invoke(
                av.controlUrl,
                serviceType,
                "Play",
                mapOf("InstanceID" to 0, "Speed" to "1"),
                timeoutMs = 6_000,
                logger = logger,
            )
        } catch (e: Exception) {
            val info = try {
                Soap.invoke(
                    av.controlUrl,
                    serviceType,
                    "GetTransportInfo",
                    mapOf("InstanceID" to 0),
                    timeoutMs = 3_000,
                    logger = logger,
                )
            } catch (_: Exception) {
                ""
            }
            val state = Xml.tag(info, "CurrentTransportState")
            if (state == "PLAYING" || state == "TRANSITIONING") {
                logger.debug("Play 返回错误但设备已在播放，忽略: ${e.message} state=$state")
                return
            }
            throw e
        }
    }

    fun pause(device: DlnaDevice) {
        val av = device.avTransport ?: throw IllegalStateException("该设备不支持 AVTransport")
        Soap.invoke(
            av.controlUrl,
            av.type.ifBlank { AV_SERVICE },
            "Pause",
            mapOf("InstanceID" to 0),
            timeoutMs = 6_000,
            logger = logger,
        )
    }

    fun resume(device: DlnaDevice) = startPlayback(device)

    fun stop(device: DlnaDevice) {
        val av = device.avTransport ?: throw IllegalStateException("该设备不支持 AVTransport")
        Soap.invoke(
            av.controlUrl,
            av.type.ifBlank { AV_SERVICE },
            "Stop",
            mapOf("InstanceID" to 0),
            timeoutMs = 6_000,
            logger = logger,
        )
    }

    fun seek(device: DlnaDevice, seconds: Double) {
        val av = device.avTransport ?: throw IllegalStateException("该设备不支持 AVTransport")
        Soap.invoke(
            av.controlUrl,
            av.type.ifBlank { AV_SERVICE },
            "Seek",
            mapOf(
                "InstanceID" to 0,
                "Unit" to "REL_TIME",
                "Target" to TimeUtil.secondsToTime(seconds),
            ),
            timeoutMs = 6_000,
            logger = logger,
        )
    }

    fun setVolume(device: DlnaDevice, volume: Int) {
        val rc = device.renderingControl ?: throw IllegalStateException("该设备不支持音量控制")
        Soap.invoke(
            rc.controlUrl,
            rc.type.ifBlank { RC_SERVICE },
            "SetVolume",
            mapOf(
                "InstanceID" to 0,
                "Channel" to "Master",
                "DesiredVolume" to volume.coerceIn(0, 100),
            ),
            timeoutMs = 6_000,
            logger = logger,
        )
    }

    /** 查询播放状态与进度；每项单独容错，老电视经常只支持其中一半 */
    fun status(device: DlnaDevice): DlnaStatus {
        val av = device.avTransport ?: return DlnaStatus()
        val serviceType = av.type.ifBlank { AV_SERVICE }
        val result = DlnaStatus()
        var transport = result.transport
        var position = 0.0
        var duration = 0.0
        var currentUrl = ""

        try {
            val info = Soap.invoke(
                av.controlUrl,
                serviceType,
                "GetTransportInfo",
                mapOf("InstanceID" to 0),
                timeoutMs = 4_000,
                logger = logger,
            )
            transport = Xml.tag(info, "CurrentTransportState").ifBlank { "UNKNOWN" }
        } catch (e: Exception) {
            logger.debug("GetTransportInfo 失败: ${e.message}")
        }
        try {
            val info = Soap.invoke(
                av.controlUrl,
                serviceType,
                "GetPositionInfo",
                mapOf("InstanceID" to 0),
                timeoutMs = 4_000,
                logger = logger,
            )
            position = TimeUtil.parseTimeToSeconds(Xml.tag(info, "RelTime"))
            duration = TimeUtil.parseTimeToSeconds(Xml.tag(info, "TrackDuration"))
            currentUrl = Xml.tag(info, "TrackURI")
        } catch (e: Exception) {
            logger.debug("GetPositionInfo 失败: ${e.message}")
        }

        var volume: Int? = null
        val rc = device.renderingControl
        if (rc != null) {
            try {
                val info = Soap.invoke(
                    rc.controlUrl,
                    rc.type.ifBlank { RC_SERVICE },
                    "GetVolume",
                    mapOf("InstanceID" to 0, "Channel" to "Master"),
                    timeoutMs = 4_000,
                    logger = logger,
                )
                volume = Xml.tag(info, "CurrentVolume").toIntOrNull()
            } catch (e: Exception) {
                logger.debug("GetVolume 失败: ${e.message}")
            }
        }
        return DlnaStatus(transport, position, duration, volume, currentUrl)
    }

    companion object {
        const val AV_SERVICE = "urn:schemas-upnp-org:service:AVTransport:1"
        const val RC_SERVICE = "urn:schemas-upnp-org:service:RenderingControl:1"
        const val CM_SERVICE = "urn:schemas-upnp-org:service:ConnectionManager:1"
        const val DLNA_FLAGS = "01700000000000000000000000000000"
        private const val SINK_TTL_MS = 10 * 60 * 1000L

        val HLS_MIMES = setOf(
            "application/vnd.apple.mpegurl",
            "application/x-mpegurl",
            "application/mpegurl",
            "audio/mpegurl",
            "audio/x-mpegurl",
        )

        fun buildProtocolInfo(mime: String): String =
            "http-get:*:$mime:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=$DLNA_FLAGS"

        fun buildDidlMetadata(title: String, url: String, mime: String): String {
            return "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" " +
                "xmlns:dc=\"http://purl.org/dc/elements/1.1/\" " +
                "xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">" +
                "<item id=\"0\" parentID=\"-1\" restricted=\"1\">" +
                "<dc:title>${Xml.escape(title.ifBlank { "OmniBox" })}</dc:title>" +
                "<upnp:class>object.item.videoItem</upnp:class>" +
                "<res protocolInfo=\"${buildProtocolInfo(mime)}\">${Xml.escape(url)}</res>" +
                "</item></DIDL-Lite>"
        }

        fun parseSinkProtocolInfo(value: String): Set<String> {
            val out = LinkedHashSet<String>()
            for (item in value.split(',')) {
                val parts = item.trim().split(':')
                if (parts.size < 3) continue
                val mime = parts[2].trim().lowercase()
                if (mime.isNotEmpty()) out.add(mime)
            }
            return out
        }

        fun mimesSupportHls(mimes: Set<String>?): Boolean? {
            if (mimes == null) return null
            if (mimes.contains("*/*") || mimes.contains("video/*")) return true
            for (mime in HLS_MIMES) if (mimes.contains(mime)) return true
            return false
        }
    }
}
