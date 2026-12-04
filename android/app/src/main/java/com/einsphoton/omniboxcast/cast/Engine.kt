package com.einsphoton.omniboxcast.cast

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * 投屏引擎：本地 HTTP 服务 + DLNA 发现控制 + 直连/中转决策 + 自动回退。
 *
 * 对外暴露的 HTTP API 与 Docker 版 src/server.mjs 完全一致，
 * 因此 web/cast.js 不需要任何改动就能直接复用。
 */
class CastEngine(
    val config: CastConfig,
    private val logger: Logger = NoopLogger,
    private val assetProvider: ((String) -> ByteArray?)? = null,
    private val publicBaseProvider: () -> String? = { null },
    initialManualDevices: List<String> = emptyList(),
    private val onManualDevice: (String) -> Unit = {},
) {
    private val codec = TokenCodec(config.secret.ifBlank { randomId(16) }, config.tokenTtlSeconds)
    private val relay = Relay(config, codec, logger)
    private val probe = SourceProbe(config, logger)
    private val dlna = DlnaClient(config, logger)
    private val scheduler = Executors.newSingleThreadScheduledExecutor { runnable ->
        Thread(runnable, "obx-cast-timer").apply { isDaemon = true }
    }
    private var server: LocalHttpServer? = null
    private var fallbackFuture: ScheduledFuture<*>? = null

    @Volatile
    private var session: Session? = null
    private var castContext: CastContext? = null

    @Volatile
    var startError: String? = null
        private set

    val port: Int get() = server?.port ?: config.port
    val running: Boolean get() = server?.isRunning == true
    val currentSession: Session? get() = session

    init {
        for (location in initialManualDevices) dlna.addManualLocation(location)
        for (location in config.seedDevices) dlna.addManualLocation(location)
    }

    @Synchronized
    fun start(): Int {
        if (server?.isRunning == true) return port
        val local = LocalHttpServer(config.port, logger) { request, exchange -> route(request, exchange) }
        server = local
        return try {
            val actual = local.start()
            startError = null
            Thread({
                try {
                    dlna.discover(refresh = true, lanBase = publicBaseProvider())
                } catch (e: Exception) {
                    logger.debug("启动预热搜索失败: ${e.message}")
                }
            }, "obx-discover-warm").apply {
                isDaemon = true
                start()
            }
            actual
        } catch (e: Exception) {
            startError = e.message ?: "投屏服务启动失败"
            logger.error("投屏服务启动失败: ${e.message}")
            throw e
        }
    }

    @Synchronized
    fun stop() {
        fallbackFuture?.cancel(false)
        fallbackFuture = null
        server?.stop()
        server = null
        scheduler.shutdownNow()
    }

    // ------------------------------------------------------------------ 路由

    private fun route(request: HttpRequest, exchange: Exchange) {
        if (request.method == "OPTIONS") {
            exchange.sendEmpty(204)
            return
        }
        val base = publicBaseFor(request)
        try {
            when {
                request.path == "/health" -> exchange.sendJson(200, healthJson(base))
                request.path == "/api/devices" -> handleDevices(request, exchange, base)
                request.path == "/api/devices/add" && request.method == "POST" ->
                    handleAddDevice(request, exchange)

                request.path == "/api/cast" && request.method == "POST" ->
                    handleCast(request, exchange, base)

                request.path == "/api/session" ->
                    exchange.sendJson(200, JSONObject().put("ok", true).put("session", snapshotJson()))

                request.path == "/api/control" && request.method == "POST" ->
                    handleControl(request, exchange)

                request.path == "/api/stop" && request.method == "POST" -> {
                    stopCasting()
                    exchange.sendJson(200, JSONObject().put("ok", true).put("session", JSONObject.NULL))
                }

                request.path == "/cast.js" ->
                    serveAsset(exchange, "web/cast.js", "text/javascript; charset=utf-8")

                request.path == "/cast.css" ->
                    serveAsset(exchange, "web/cast.css", "text/css; charset=utf-8")

                request.path == "/favicon.ico" -> exchange.sendEmpty(204)

                request.path.startsWith("/r/") -> {
                    val segments = request.path.split('/').filter { it.isNotEmpty() }
                    relay.handle(request, exchange, segments.getOrNull(1) ?: "", base)
                }

                request.path.startsWith("/ts/") ->
                    exchange.sendText(400, "Android 版暂不支持 ffmpeg 兼容转封装，请让电视直连或走中转")

                else -> exchange.sendJson(404, JSONObject().put("ok", false).put("error", "not found"))
            }
        } catch (e: Exception) {
            logger.error("请求处理失败 ${request.method} ${request.path}: ${e.message}")
            try {
                exchange.sendJson(500, JSONObject().put("ok", false).put("error", "internal error"))
            } catch (_: Exception) {
            }
        }
    }

    private fun healthJson(base: String): JSONObject = JSONObject()
        .put("ok", true)
        .put("name", "omnibox-cast")
        .put("version", config.version)
        .put("port", port)
        .put("base", base)
        .put(
            "capabilities",
            JSONObject()
                .put("dlna", true)
                .put("remux", config.remux)
                .put("lanScan", config.lanScan)
                .put("direct", true)
                .put("probe", true),
        )
        .put(
            "defaults",
            JSONObject()
                .put("userAgent", config.userAgent)
                .put("referer", config.referer)
                .put("preferDirect", config.preferDirect)
                .put("autoFallback", config.autoFallback),
        )

    private fun serveAsset(exchange: Exchange, path: String, contentType: String) {
        val bytes = assetProvider?.invoke(path)
        if (bytes == null || bytes.isEmpty()) {
            exchange.sendText(404, "not found")
            return
        }
        exchange.sendBytes(200, contentType, bytes, mapOf("cache-control" to "no-cache"))
    }

    // ------------------------------------------------------------------ 设备

    private fun handleDevices(request: HttpRequest, exchange: Exchange, base: String) {
        val refresh = request.query["refresh"] == "1"
        val requestedLan = request.query["lanBase"] ?: ""
        val lanBase = if (LanScan.lanPrefixFromBase(requestedLan).isNotEmpty()) requestedLan else base
        val devices = dlna.discover(refresh = refresh, lanBase = lanBase)
        val array = JSONArray()
        for (device in dlna.publicList()) array.put(deviceJson(device))
        exchange.sendJson(
            200,
            JSONObject()
                .put("ok", true)
                .put("devices", array)
                .put("count", devices.size)
                .put("lanBase", lanBase),
        )
    }

    private fun handleAddDevice(request: HttpRequest, exchange: Exchange) {
        val body = request.jsonBody()
        val address = body.optString("address", "").trim()
        val candidates = descriptionCandidates(address)
        if (candidates.isEmpty()) {
            exchange.sendJson(
                400,
                JSONObject().put("ok", false).put(
                    "error",
                    "请输入投影仪 IP / IP:端口 / 描述地址，例如 192.168.1.20 或 http://192.168.1.20:49152/description.xml",
                ),
            )
            return
        }

        var added: List<DlnaDevice> = emptyList()
        var foundUrl = ""
        for (url in candidates) {
            try {
                val list = dlna.addByDescription(url)
                if (list.isNotEmpty()) {
                    added = list
                    foundUrl = url
                    break
                }
            } catch (e: Exception) {
                logger.debug("手动添加设备失败 $url: ${e.message}")
            }
        }

        if (added.isEmpty()) {
            exchange.sendJson(
                404,
                JSONObject().put("ok", false).put("error", "没有找到可投屏的 DLNA 设备，请确认 IP、端口和电视/投影仪的 DLNA 开关"),
            )
            return
        }
        dlna.addManualLocation(foundUrl)
        onManualDevice(foundUrl)
        logger.info("手动添加设备 ${added.joinToString(" / ") { it.name }}")

        val array = JSONArray()
        for (device in added) {
            array.put(
                deviceJson(
                    DeviceInfo(
                        id = device.id,
                        name = device.name,
                        model = device.model,
                        manufacturer = device.manufacturer,
                        supportsVolume = device.renderingControl != null,
                    ),
                ),
            )
        }
        exchange.sendJson(200, JSONObject().put("ok", true).put("devices", array))
    }

    private fun deviceJson(info: DeviceInfo): JSONObject = JSONObject()
        .put("id", info.id)
        .put("name", info.name)
        .put("protocol", "dlna")
        .put("model", info.model)
        .put("manufacturer", info.manufacturer)
        .put("supportsVolume", info.supportsVolume)

    private fun descriptionCandidates(address: String): List<String> {
        val text = address.trim()
        if (text.isEmpty()) return emptyList()
        if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(text)) return listOf(text)

        val withPort = Regex("^(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d+)$").find(text)
        if (withPort != null) {
            val ip = withPort.groupValues[1]
            val port = withPort.groupValues[2]
            return listOf("http://$ip:$port/description.xml", "http://$ip:$port/rootDesc.xml")
        }

        val ipOnly = Regex("^(\\d{1,3}(?:\\.\\d{1,3}){3})$").find(text)
        if (ipOnly != null) {
            val result = ArrayList<String>()
            for (port in config.lanScanPorts.take(6)) {
                result.add("http://$text:$port/description.xml")
                result.add("http://$text:$port/rootDesc.xml")
            }
            return result
        }
        return emptyList()
    }

    // ------------------------------------------------------------------ 投屏

    private fun handleCast(request: HttpRequest, exchange: Exchange, base: String) {
        val body = request.jsonBody()
        val deviceId = body.optString("deviceId", "")
        val rawUrl = body.optString("url", "").trim()
        val title = body.optString("title", "OmniBox").take(200)
        var mode = body.optString("mode", "auto").lowercase(Locale.US)
        if (mode == "direct") mode = CastMode.RELAY
        if (mode != "auto" && mode != CastMode.SOURCE && mode != CastMode.RELAY && mode != CastMode.REMUX) {
            exchange.sendJson(400, JSONObject().put("ok", false).put("error", "未知投屏模式: $mode"))
            return
        }
        if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(rawUrl)) {
            exchange.sendJson(400, JSONObject().put("ok", false).put("error", "播放地址无效，只支持 http(s) 链接"))
            return
        }
        if (deviceId.isEmpty()) {
            exchange.sendJson(400, JSONObject().put("ok", false).put("error", "缺少投屏设备"))
            return
        }

        val headers = LinkedHashMap<String, String>()
        body.optJSONObject("headers")?.let { obj ->
            for (key in obj.keys()) headers[key] = obj.optString(key, "")
        }
        val preferDirect = if (body.has("preferDirect")) body.optBoolean("preferDirect", true) else config.preferDirect
        val allowRemux = if (body.has("allowRemux")) body.optBoolean("allowRemux", true) else true

        var device = dlna.get(deviceId)
        if (device == null) {
            dlna.discover(refresh = true, lanBase = base)
            device = dlna.get(deviceId)
        }
        if (device == null) {
            exchange.sendJson(404, JSONObject().put("ok", false).put("error", "设备已离线，请重新搜索"))
            return
        }

        val probeResult = if (mode == "auto" && preferDirect) probe.inspect(rawUrl, headers) else null
        val hls = probeResult?.hls ?: Urls.isPlaylistUrl(rawUrl)
        val deviceSupportsHls = if (probeResult?.directOk == true && hls) {
            try {
                dlna.supportsHls(device)
            } catch (_: Exception) {
                null
            }
        } else {
            null
        }

        val plan = CastPlan.plan(
            requested = mode,
            preferDirect = preferDirect,
            allowRemux = allowRemux,
            remuxAvailable = config.remux,
            hls = hls,
            probe = probeResult,
            deviceSupportsHls = deviceSupportsHls,
        )
        if (plan.mode == CastMode.REMUX) {
            exchange.sendJson(
                400,
                JSONObject().put("ok", false).put("error", "Android 版暂不支持 ffmpeg 兼容转封装（需要电视本身支持该格式，或改用中转）"),
            )
            return
        }

        val context = CastContext(
            rawUrl = rawUrl,
            headers = headers,
            title = title,
            base = base,
            allowRemux = allowRemux,
            hls = hls,
            contentType = probeResult?.contentType ?: "",
        )

        try {
            val created = try {
                startCast(device, context, plan)
            } catch (e: Exception) {
                if (plan.mode != CastMode.SOURCE) throw e
                logger.warn("直连被设备拒绝，改用中转重试 ${device.name}: ${e.message}")
                val retry = fallbackPlan(context, "直连失败（${e.message}），已改用中转")
                startCast(device, context, retry, FallbackInfo(CastMode.SOURCE, retry.reason, TimeUtil.isoNow()))
            }
            exchange.sendJson(
                200,
                JSONObject()
                    .put("ok", true)
                    .put("session", sessionJson(created))
                    .put("note", created.reason),
            )
        } catch (e: Exception) {
            logger.warn("发起投屏失败 ${device.name}: ${e.message}")
            exchange.sendJson(502, JSONObject().put("ok", false).put("error", "投屏失败：${e.message}"))
        }
    }

    @Synchronized
    private fun startCast(
        device: DlnaDevice,
        context: CastContext,
        plan: CastPlanResult,
        fallback: FallbackInfo? = null,
    ): Session {
        fallbackFuture?.cancel(false)
        fallbackFuture = null

        val mime = if (plan.mode == CastMode.REMUX) "video/mpeg" else effectiveMime(context, plan)
        val targetUrl = if (plan.mode == CastMode.SOURCE) {
            context.rawUrl
        } else if (plan.mode == CastMode.REMUX) {
            "${context.base.trimEnd('/')}/ts/unknown/stream.ts"
        } else {
            relay.targetUrlFor(context.base, context.rawUrl, context.headers, mime)
        }

        val current = session
        if (current != null && current.deviceId != device.id) {
            dlna.get(current.deviceId)?.let { previous ->
                try {
                    dlna.stop(previous)
                } catch (e: Exception) {
                    logger.debug("停止旧会话失败: ${e.message}")
                }
            }
        }

        val startedAt = System.currentTimeMillis()
        dlna.play(device, targetUrl, mime, context.title)

        val created = Session(
            id = randomId(6),
            deviceId = device.id,
            deviceName = device.name,
            deviceModel = device.model,
            mode = plan.mode,
            modeLabel = plan.label,
            reason = plan.reason,
            direct = plan.mode == CastMode.SOURCE,
            seekable = plan.mode != CastMode.REMUX,
            title = context.title,
            originUrl = context.rawUrl,
            targetUrl = targetUrl,
            mime = mime,
            fallback = fallback,
            startedAt = TimeUtil.isoNow(),
        )
        session = created
        castContext = context
        logger.info("投屏成功 -> ${device.name} mode=${plan.mode} ${plan.reason} ${System.currentTimeMillis() - startedAt}ms")
        if (plan.mode == CastMode.SOURCE) scheduleDirectCheck(created.id, 1)
        return created
    }

    private fun effectiveMime(context: CastContext, plan: CastPlanResult): String {
        if (plan.mode == CastMode.REMUX || context.hls) return "application/vnd.apple.mpegurl"
        val contentType = context.contentType.substringBefore(';').trim().lowercase(Locale.US)
        if (contentType.startsWith("video/") || contentType.startsWith("audio/")) return contentType
        return Urls.guessMime(context.rawUrl)
    }

    private fun fallbackPlan(context: CastContext, reason: String): CastPlanResult {
        val mode = if (context.hls && context.allowRemux && config.remux) CastMode.REMUX else CastMode.RELAY
        return CastPlanResult(mode, reason, CastModeText.label(mode), CastModeText.HINT[mode] ?: "")
    }

    private fun scheduleDirectCheck(sessionId: String, attempt: Int) {
        if (!config.autoFallback) return
        fallbackFuture?.cancel(false)
        fallbackFuture = scheduler.schedule({
            try {
                checkDirect(sessionId, attempt)
            } catch (e: Exception) {
                logger.debug("自动回退检查失败: ${e.message}")
            }
        }, config.fallbackDelayMs, TimeUnit.MILLISECONDS)
    }

    private fun checkDirect(sessionId: String, attempt: Int) {
        val current = session ?: return
        if (current.id != sessionId || current.mode != CastMode.SOURCE) return
        val device = dlna.get(current.deviceId) ?: return
        val context = castContext ?: return

        val transport = try {
            dlna.status(device).transport
        } catch (e: Exception) {
            logger.debug("直连状态检查失败: ${e.message}")
            return
        }
        if (transport != "STOPPED" && transport != "NO_MEDIA_PRESENT") return
        if (attempt < config.fallbackChecks) {
            scheduleDirectCheck(sessionId, attempt + 1)
            return
        }

        logger.warn("「${device.name}」直连 $attempt 次检查都没开播，自动改用中转")
        try {
            Thread.sleep(300)
            val plan = fallbackPlan(context, "直连没有开播，已自动改用中转")
            startCast(device, context, plan, FallbackInfo(CastMode.SOURCE, plan.reason, TimeUtil.isoNow()))
        } catch (e: Exception) {
            logger.warn("自动退回中转失败: ${e.message}")
        }
    }

    @Synchronized
    fun stopCasting() {
        fallbackFuture?.cancel(false)
        fallbackFuture = null
        val current = session
        session = null
        castContext = null
        if (current != null) {
            dlna.get(current.deviceId)?.let { device ->
                try {
                    dlna.stop(device)
                    logger.info("停止投屏 ${current.deviceName}")
                } catch (e: Exception) {
                    logger.debug("停止失败: ${e.message}")
                }
            }
        }
    }

    private fun handleControl(request: HttpRequest, exchange: Exchange) {
        val body = request.jsonBody()
        val action = body.optString("action", "")
        val current = session
        if (current == null) {
            exchange.sendJson(409, JSONObject().put("ok", false).put("error", "当前没有投屏会话"))
            return
        }
        val device = dlna.get(current.deviceId)
        if (device == null) {
            exchange.sendJson(404, JSONObject().put("ok", false).put("error", "投屏设备已离线"))
            return
        }

        try {
            when (action) {
                "play" -> dlna.resume(device)
                "pause" -> dlna.pause(device)
                "stop" -> {
                    stopCasting()
                    exchange.sendJson(200, JSONObject().put("ok", true).put("session", JSONObject.NULL))
                    return
                }

                "fallback" -> {
                    val context = castContext
                    if (context == null) {
                        exchange.sendJson(409, JSONObject().put("ok", false).put("error", "缺少投屏上下文，请重新投屏"))
                        return
                    }
                    val plan = fallbackPlan(context, "已手动切换到服务端中转")
                    startCast(device, context, plan, FallbackInfo(current.mode, plan.reason, TimeUtil.isoNow()))
                }

                "seek" -> {
                    if (!current.seekable) {
                        exchange.sendJson(400, JSONObject().put("ok", false).put("error", "兼容模式下不支持拖动进度"))
                        return
                    }
                    dlna.seek(device, body.optDouble("value", 0.0))
                }

                "volume" -> dlna.setVolume(device, body.optInt("value", 0))

                else -> {
                    exchange.sendJson(400, JSONObject().put("ok", false).put("error", "未知操作: $action"))
                    return
                }
            }
        } catch (e: Exception) {
            logger.warn("控制失败 $action: ${e.message}")
            exchange.sendJson(502, JSONObject().put("ok", false).put("error", e.message ?: "控制失败"))
            return
        }
        exchange.sendJson(200, JSONObject().put("ok", true).put("session", snapshotJson()))
    }

    // ------------------------------------------------------------------ 会话 JSON

    private fun sessionJson(session: Session): JSONObject {
        val fallback = session.fallback?.let {
            JSONObject().put("from", it.from).put("reason", it.reason).put("at", it.at)
        } ?: JSONObject.NULL
        return JSONObject()
            .put("id", session.id)
            .put("deviceId", session.deviceId)
            .put("deviceName", session.deviceName)
            .put("deviceModel", session.deviceModel)
            .put("mode", session.mode)
            .put("modeLabel", session.modeLabel)
            .put("reason", session.reason)
            .put("direct", session.direct)
            .put("seekable", session.seekable)
            .put("title", session.title)
            .put("originUrl", session.originUrl)
            .put("targetUrl", session.targetUrl)
            .put("mime", session.mime)
            .put("fallback", fallback)
            .put("startedAt", session.startedAt)
    }

    /** 供首页/通知使用的快照；会顺便向电视要一次播放状态 */
    fun snapshot(): JSONObject? = if (session == null) null else snapshotJson() as JSONObject

    private fun snapshotJson(): Any {
        val current = session ?: return JSONObject.NULL
        val json = sessionJson(current)
        json.put("transport", "UNKNOWN")
        json.put("position", 0)
        json.put("duration", 0)
        json.put("volume", JSONObject.NULL)
        json.put("online", true)
        json.put("supportsVolume", false)

        val device = dlna.get(current.deviceId)
        if (device == null) {
            json.put("online", false)
            return json
        }
        json.put("supportsVolume", device.renderingControl != null)
        try {
            val status = dlna.status(device)
            json.put("transport", status.transport)
            json.put("position", status.position)
            json.put("duration", status.duration)
            if (status.volume != null) json.put("volume", status.volume) else json.put("volume", JSONObject.NULL)
        } catch (e: Exception) {
            json.put("online", false)
            json.put("error", e.message ?: "设备状态查询失败")
        }
        return json
    }

    private fun publicBaseFor(request: HttpRequest): String {
        val hostHeader = request.header("host")?.trim().orEmpty()
        if (hostHeader.isNotEmpty()) {
            val host = hostHeader.substringBefore(':')
            if (!Urls.isLoopbackHost(host)) {
                val proto = request.header("x-forwarded-proto")
                    ?.substringBefore(',')?.trim()?.ifBlank { null } ?: "http"
                return "$proto://$hostHeader"
            }
        }
        val configured = publicBaseProvider()?.trim()?.trimEnd('/')
        if (!configured.isNullOrEmpty()) return configured
        return "http://127.0.0.1:$port"
    }
}
