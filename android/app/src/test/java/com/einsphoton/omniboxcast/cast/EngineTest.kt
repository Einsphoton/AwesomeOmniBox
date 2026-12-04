package com.einsphoton.omniboxcast.cast

import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.HttpURLConnection
import java.net.URL

/**
 * 端到端：本地 HTTP API -> SSDP 种子设备 -> 假电视 SOAP -> 直连 / 中转 / HLS 重写。
 */
class EngineTest {

    private lateinit var origin: FakeOrigin
    private lateinit var renderer: FakeRenderer
    private lateinit var engine: CastEngine

    @Before
    fun setUp() {
        origin = FakeOrigin().start()
        renderer = FakeRenderer().start()
        val config = CastConfig(
            port = 0,
            ssdpEnabled = false,
            lanScan = false,
            autoFallback = false,
            discoveryTimeoutMs = 1_500,
            probeTimeoutMs = 1_500,
            probeCacheMs = 0L,
            // 测试源站跑在本机回环上：真实设备场景里这种地址电视访问不到，
            // 但单测需要允许它，等价于 Docker 版的 CAST_PROBE_LOOPBACK=0
            probeLoopback = false,
            seedDevices = listOf(renderer.descriptionUrl()),
        )
        engine = CastEngine(
            config = config,
            logger = NoopLogger,
            assetProvider = null,
            publicBaseProvider = { "http://127.0.0.1:${engine.port}" },
        )
        engine.start()
    }

    @After
    fun tearDown() {
        try {
            engine.stop()
        } catch (_: Exception) {
        }
        renderer.stop()
        origin.stop()
    }

    @Test
    fun discoversCastsPausesSeeksAndStops() {
        val deviceId = firstDeviceId()

        val cast = postJson("/api/cast", castBody(deviceId, "${origin.base()}/movie.mp4", preferDirect = true))
        assertEquals(200, cast.first)
        val session = JSONObject(cast.second).getJSONObject("session")
        assertEquals("source", session.getString("mode"))
        assertEquals("${origin.base()}/movie.mp4", renderer.lastUri)
        assertTrue(renderer.calls.contains("SetAVTransportURI"))
        assertTrue(renderer.calls.contains("Play"))

        val snapshot = JSONObject(getText("/api/session")).getJSONObject("session")
        assertEquals("PLAYING", snapshot.getString("transport"))
        assertEquals(60.0, snapshot.getDouble("position"), 0.1)
        assertEquals(3600.0, snapshot.getDouble("duration"), 0.1)
        assertEquals(30, snapshot.getInt("volume"))
        assertTrue(snapshot.getBoolean("online"))

        val paused = postJson("/api/control", JSONObject().put("action", "pause"))
        assertEquals(200, paused.first)
        assertEquals("PAUSED_PLAYBACK", renderer.transport)

        val seek = postJson("/api/control", JSONObject().put("action", "seek").put("value", 120))
        assertEquals(200, seek.first)
        assertTrue(renderer.calls.contains("Seek"))

        val volume = postJson("/api/control", JSONObject().put("action", "volume").put("value", 55))
        assertEquals(200, volume.first)
        assertTrue(renderer.calls.contains("SetVolume"))

        val stopped = postJson("/api/stop", JSONObject())
        assertEquals(200, stopped.first)
        val after = JSONObject(getText("/api/session"))
        assertTrue(after.isNull("session"))
        assertEquals("STOPPED", renderer.transport)
    }

    @Test
    fun fallsBackToRelayWhenOriginRequiresReferer() {
        origin.requireReferer = true
        val deviceId = firstDeviceId()
        val url = "${origin.base()}/movie.mp4"

        val cast = postJson("/api/cast", castBody(deviceId, url, preferDirect = true))
        assertEquals(200, cast.first)
        val session = JSONObject(cast.second).getJSONObject("session")
        assertEquals("relay", session.getString("mode"))
        assertTrue(session.getBoolean("direct").not())
        val target = session.getString("targetUrl")
        assertTrue(target.startsWith("http://127.0.0.1:${engine.port}/r/"))
        assertTrue(target.endsWith(".mp4"))

        // 电视拿到的中转地址应该能取到源站内容，且由 App 补上 Referer
        val downloaded = download(target)
        assertArrayEquals(origin.mp4Bytes, downloaded)
        assertTrue(origin.lastReferer.startsWith("http://127.0.0.1:"))
    }

    @Test
    fun automaticallyFallsBackToRelayWhenDirectNeverStarts() {
        engine.stop()
        renderer.failFirstPlay = true
        val config = CastConfig(
            port = 0,
            ssdpEnabled = false,
            lanScan = false,
            autoFallback = true,
            fallbackDelayMs = 120,
            fallbackChecks = 1,
            discoveryTimeoutMs = 1_500,
            probeTimeoutMs = 1_500,
            probeCacheMs = 0L,
            probeLoopback = false,
            seedDevices = listOf(renderer.descriptionUrl()),
        )
        lateinit var fallbackEngine: CastEngine
        fallbackEngine = CastEngine(
            config = config,
            logger = NoopLogger,
            assetProvider = null,
            publicBaseProvider = { "http://127.0.0.1:${fallbackEngine.port}" },
        )
        fallbackEngine.start()
        engine = fallbackEngine

        val deviceId = firstDeviceId()
        val cast = postJson("/api/cast", castBody(deviceId, "${origin.base()}/movie.mp4", preferDirect = true))
        assertEquals(200, cast.first)
        assertEquals("source", JSONObject(cast.second).getJSONObject("session").getString("mode"))

        // 假电视第一次 Play 故意停在 NO_MEDIA_PRESENT，等服务端自动改走中转
        Thread.sleep(1_500)
        val session = JSONObject(getText("/api/session")).getJSONObject("session")
        assertEquals("relay", session.getString("mode"))
        assertEquals("source", session.getJSONObject("fallback").getString("from"))
        assertTrue(renderer.lastUri.contains("/r/"))
        assertEquals(2, renderer.playCount)
    }

    @Test
    fun rewritesHlsPlaylistThroughRelay() {
        origin.playlist = """
            #EXTM3U
            #EXT-X-TARGETDURATION:10
            #EXT-X-KEY:METHOD=AES-128,URI="key.bin"
            #EXTINF:10,
            seg.ts
        """.trimIndent()
        val deviceId = firstDeviceId()
        val url = "${origin.base()}/master.m3u8"

        // 显式关闭直连：走中转，验证 m3u8 里的相对地址全部被改写成中转地址
        val cast = postJson("/api/cast", castBody(deviceId, url, preferDirect = false))
        assertEquals(200, cast.first)
        val session = JSONObject(cast.second).getJSONObject("session")
        assertEquals("relay", session.getString("mode"))

        val playlist = getText(session.getString("targetUrl").substringAfter("http://127.0.0.1:${engine.port}"))
        assertTrue(playlist.contains("#EXTM3U"))
        assertTrue(playlist.contains("URI=\"http://127.0.0.1:${engine.port}/r/"))
        assertTrue(playlist.contains("http://127.0.0.1:${engine.port}/r/"))
        assertFalse(playlist.contains("\nseg.ts"))
    }

    @Test
    fun rejectsInvalidTokensAndAddresses() {
        val invalid = getText("/r/not-a-token/stream.mp4")
        assertTrue(invalid.contains("投屏链接已失效"))

        val bad = postJson("/api/cast", JSONObject().put("url", "ftp://x/y.mp4").put("deviceId", "x"))
        assertEquals(400, bad.first)
    }

    @Test
    fun reportsHealthAndRemuxIsUnavailable() {
        val health = JSONObject(getText("/health"))
        assertEquals("omnibox-cast", health.getString("name"))
        assertFalse(health.getJSONObject("capabilities").getBoolean("remux"))
        assertTrue(health.getJSONObject("capabilities").getBoolean("direct"))
    }

    // ------------------------------------------------------------------ helpers

    private fun firstDeviceId(): String {
        val response = JSONObject(getText("/api/devices?refresh=1"))
        val devices = response.getJSONArray("devices")
        assertTrue(devices.length() > 0)
        val device = devices.getJSONObject(0)
        assertEquals("客厅电视 4K", device.getString("name"))
        assertNotNull(device.getString("id"))
        return device.getString("id")
    }

    private fun castBody(deviceId: String, url: String, preferDirect: Boolean): JSONObject = JSONObject()
        .put("deviceId", deviceId)
        .put("url", url)
        .put("title", "测试影片")
        .put("mode", "auto")
        .put("preferDirect", preferDirect)
        .put("allowRemux", false)

    private fun baseUrl(path: String): String =
        if (path.startsWith("http")) path else "http://127.0.0.1:${engine.port}$path"

    private fun getText(path: String): String {
        val connection = URL(baseUrl(path)).openConnection() as HttpURLConnection
        connection.requestMethod = "GET"
        connection.connectTimeout = 5_000
        connection.readTimeout = 20_000
        connection.useCaches = false
        val status = connection.responseCode
        val stream = if (status >= 400) connection.errorStream else connection.inputStream
        return try {
            stream?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
        } finally {
            connection.disconnect()
        }
    }

    private fun postJson(path: String, body: JSONObject): Pair<Int, String> {
        val connection = URL(baseUrl(path)).openConnection() as HttpURLConnection
        connection.requestMethod = "POST"
        connection.connectTimeout = 5_000
        connection.readTimeout = 20_000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        val payload = body.toString().toByteArray(Charsets.UTF_8)
        connection.setFixedLengthStreamingMode(payload.size)
        connection.outputStream.use { it.write(payload) }
        val status = connection.responseCode
        val stream = if (status >= 400) connection.errorStream else connection.inputStream
        val text = stream?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
        connection.disconnect()
        return status to text
    }

    private fun download(url: String): ByteArray {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.requestMethod = "GET"
        connection.connectTimeout = 5_000
        connection.readTimeout = 20_000
        connection.useCaches = false
        return try {
            connection.inputStream.use { it.readBytes() }
        } finally {
            connection.disconnect()
        }
    }
}
