package com.einsphoton.omniboxcast.cast

/**
 * 解析 UPnP 设备描述 XML，抽出 AVTransport / RenderingControl / ConnectionManager 的控制地址。
 *
 * 用宽松的正则解析而不是 DOM：DLNA 设备描述结构固定、体积小，
 * 而且不少老电视的描述文件带乱七八糟的命名空间前缀，正则反而更宽容。
 */
object DeviceDescription {

    private val DEVICE_RE = Regex("<device(\\s[^>]*)?>|</device>", RegexOption.IGNORE_CASE)
    private val SERVICE_RE = Regex("<service(\\s[^>]*)?>([\\s\\S]*?)</service>", RegexOption.IGNORE_CASE)

    fun parse(xml: String, location: String): List<DlnaDevice> {
        val devices = ArrayList<DlnaDevice>()
        for (block in extractDeviceBlocks(xml)) {
            val services = extractServices(block)
            val deviceType = Xml.tag(block, "deviceType")
            val avTransport = services.firstOrNull { it.serviceType.endsWith("AVTransport:1", true) }
            val renderingControl = services.firstOrNull { it.serviceType.endsWith("RenderingControl:1", true) }
            val connectionManager = services.firstOrNull { it.serviceType.endsWith("ConnectionManager:1", true) }

            val isRenderer = deviceType.contains("MediaRenderer", true) || avTransport != null
            if (!isRenderer) continue

            val name = Xml.tag(block, "friendlyName")
            if (name.isBlank()) continue
            val udn = Xml.tag(block, "UDN")

            devices.add(
                DlnaDevice(
                    id = udn.ifBlank { location },
                    name = name,
                    model = Xml.tag(block, "modelName"),
                    manufacturer = Xml.tag(block, "manufacturer"),
                    location = location,
                    deviceType = deviceType,
                    avTransport = avTransport?.let {
                        DlnaService(it.serviceType, Urls.resolve(location, it.controlUrl))
                    },
                    renderingControl = renderingControl?.let {
                        DlnaService(it.serviceType, Urls.resolve(location, it.controlUrl))
                    },
                    connectionManager = connectionManager?.let {
                        DlnaService(it.serviceType, Urls.resolve(location, it.controlUrl))
                    },
                ),
            )
        }
        return devices
    }

    fun fetch(location: String, timeoutMs: Int = 5_000, logger: Logger = NoopLogger): List<DlnaDevice> {
        val xml = try {
            Http.getText(
                location,
                mapOf("user-agent" to "OmniBoxCast/1.0 UPnP/1.1"),
                connectTimeoutMs = minOf(timeoutMs, 5_000),
                readTimeoutMs = timeoutMs,
                limit = 1024 * 1024,
            )
        } catch (e: Exception) {
            logger.debug("描述文件拉取失败 ${location}: ${e.message}")
            null
        }
        if (xml.isNullOrBlank()) return emptyList()
        return try {
            parse(xml, location)
        } catch (e: Exception) {
            logger.debug("描述文件解析失败 ${location}: ${e.message}")
            emptyList()
        }
    }

    /**
     * 扫描出所有 <device> 块，支持嵌套。
     * 每个 <device> 单独成块：有些电视把 AVTransport 放在 embedded device 里，
     * 只看最外层会漏掉真正能投屏的渲染器。
     */
    internal fun extractDeviceBlocks(xml: String): List<String> {
        val blocks = ArrayList<String>()
        val stack = ArrayDeque<Int>()
        for (match in DEVICE_RE.findAll(xml)) {
            if (match.value.startsWith("</", ignoreCase = true)) {
                if (stack.isNotEmpty()) {
                    val start = stack.removeLast()
                    blocks.add(xml.substring(start, match.range.last + 1))
                }
            } else {
                stack.addLast(match.range.first)
            }
        }
        return blocks
    }

    private data class RawService(val serviceType: String, val controlUrl: String)

    private fun extractServices(block: String): List<RawService> {
        val services = ArrayList<RawService>()
        for (match in SERVICE_RE.findAll(block)) {
            val body = match.groupValues[2]
            val serviceType = Xml.tag(body, "serviceType")
            val controlUrl = Xml.tag(body, "controlURL")
            if (serviceType.isBlank() || controlUrl.isBlank()) continue
            services.add(RawService(serviceType, controlUrl))
        }
        return services
    }
}
