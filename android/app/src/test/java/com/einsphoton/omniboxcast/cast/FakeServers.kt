package com.einsphoton.omniboxcast.cast

import java.nio.charset.StandardCharsets
import java.util.Collections

/**
 * 测试用的假 DLNA 渲染器（对应 test/fixtures/fake-renderer.mjs）。
 */
class FakeRenderer(
    private val name: String = "客厅电视 4K",
    private val udn: String = "uuid:fake-renderer-1",
) {
    private var server: TinyHttpServer? = null

    var port: Int = 0
        private set

    val calls: MutableList<String> = Collections.synchronizedList(ArrayList())
    var transport: String = "NO_MEDIA_PRESENT"
    var lastUri: String = ""
    var lastMetadata: String = ""
    var playCount: Int = 0
    var failFirstPlay: Boolean = false
    var protocolInfo: String =
        "http-get:*:video/mp4:*,http-get:*:video/mpeg:*,http-get:*:application/vnd.apple.mpegurl:*"

    fun start(): FakeRenderer {
        val http = TinyHttpServer { request -> handle(request) }.start()
        server = http
        port = http.port
        return this
    }

    fun base(): String = "http://127.0.0.1:$port"

    fun descriptionUrl(): String = "${base()}/description.xml"

    fun stop() {
        server?.stop()
        server = null
    }

    private fun handle(request: TinyHttpServer.Req): TinyHttpServer.Resp {
        val path = request.path
        return when {
            path.endsWith("description.xml") -> {
                val xml = """
                    <?xml version="1.0" encoding="utf-8"?>
                    <root xmlns="urn:schemas-upnp-org:device-1-0">
                      <specVersion><major>1</major><minor>0</minor></specVersion>
                      <device>
                        <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
                        <friendlyName>$name</friendlyName>
                        <manufacturer>FakeCorp</manufacturer>
                        <modelName>TV-TEST-1000</modelName>
                        <UDN>$udn</UDN>
                        <serviceList>
                          <service>
                            <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
                            <serviceId>urn:upnp-org:serviceId:AVTransport</serviceId>
                            <controlURL>/control/av</controlURL>
                            <eventSubURL>/event/av</eventSubURL>
                          </service>
                          <service>
                            <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
                            <serviceId>urn:upnp-org:serviceId:RenderingControl</serviceId>
                            <controlURL>/control/rc</controlURL>
                            <eventSubURL>/event/rc</eventSubURL>
                          </service>
                          <service>
                            <serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType>
                            <serviceId>urn:upnp-org:serviceId:ConnectionManager</serviceId>
                            <controlURL>/control/cm</controlURL>
                            <eventSubURL>/event/cm</eventSubURL>
                          </service>
                        </serviceList>
                      </device>
                    </root>
                """.trimIndent()
                TinyHttpServer.Resp(200, "text/xml; charset=utf-8", xml.toByteArray())
            }

            path.startsWith("/control/") -> {
                val body = request.body.toString(StandardCharsets.UTF_8)
                val soapAction = request.header("SOAPAction") ?: ""
                val action = soapAction.substringAfter('#').trim().trim('"')
                if (action.isNotEmpty()) calls.add(action)
                val inner = when (action) {
                    "SetAVTransportURI" -> {
                        lastUri = tag(body, "CurrentURI")
                        lastMetadata = tag(body, "CurrentURIMetaData")
                        ""
                    }

                    "Play" -> {
                        playCount += 1
                        transport = if (failFirstPlay && playCount == 1) "NO_MEDIA_PRESENT" else "PLAYING"
                        ""
                    }

                    "Pause" -> {
                        transport = "PAUSED_PLAYBACK"
                        ""
                    }

                    "Stop" -> {
                        transport = "STOPPED"
                        ""
                    }

                    "Seek" -> ""

                    "GetTransportInfo" ->
                        "<CurrentTransportState>$transport</CurrentTransportState>" +
                            "<CurrentTransportStatus>OK</CurrentTransportStatus>"

                    "GetPositionInfo" ->
                        "<TrackDuration>01:00:00</TrackDuration>" +
                            "<RelTime>00:01:00</RelTime>" +
                            "<TrackURI>$lastUri</TrackURI>"

                    "GetVolume" -> "<CurrentVolume>30</CurrentVolume>"
                    "SetVolume" -> ""
                    "GetProtocolInfo" -> "<SinkProtocolInfo>$protocolInfo</SinkProtocolInfo>"
                    else -> ""
                }
                val envelope = """
                    <?xml version="1.0" encoding="utf-8"?>
                    <s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
                      <s:Body><u:${action}Response xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">$inner</u:${action}Response></s:Body>
                    </s:Envelope>
                """.trimIndent()
                TinyHttpServer.Resp(200, "text/xml; charset=utf-8", envelope.toByteArray())
            }

            else -> TinyHttpServer.Resp(404, "text/plain", "not found".toByteArray())
        }
    }

    private fun tag(xml: String, name: String): String {
        val match = Regex("<(?:[\\w-]+:)?$name>([\\s\\S]*?)</(?:[\\w-]+:)?$name>").find(xml) ?: return ""
        return Xml.decode(match.groupValues[1].trim())
    }
}

/**
 * 测试用的假源站：可要求 Referer、支持 Range、可返回 m3u8。
 */
class FakeOrigin {
    private var server: TinyHttpServer? = null

    var port: Int = 0
        private set

    @Volatile
    var requireReferer: Boolean = false

    @Volatile
    var playlist: String? = null

    val mp4Bytes: ByteArray = ByteArray(4096) { (it % 251).toByte() }

    @Volatile
    var lastReferer: String = ""

    fun start(): FakeOrigin {
        val http = TinyHttpServer { request -> handle(request) }.start()
        server = http
        port = http.port
        return this
    }

    fun base(): String = "http://127.0.0.1:$port"

    fun stop() {
        server?.stop()
        server = null
    }

    private fun handle(request: TinyHttpServer.Req): TinyHttpServer.Resp {
        lastReferer = request.header("Referer") ?: ""
        if (requireReferer && lastReferer.isBlank()) {
            return TinyHttpServer.Resp(403, "text/plain", "forbidden".toByteArray())
        }
        val path = request.path
        return when {
            path.endsWith(".m3u8") -> {
                val body = (playlist ?: "#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nseg.ts\n")
                    .toByteArray()
                TinyHttpServer.Resp(200, "application/vnd.apple.mpegurl", body)
            }

            path.endsWith(".ts") ->
                TinyHttpServer.Resp(200, "video/mp2t", "TS-SEGMENT".toByteArray())

            else -> {
                val range = request.header("Range")
                if (range != null && range.startsWith("bytes=")) {
                    val parts = range.removePrefix("bytes=").split("-")
                    val start = parts.getOrNull(0)?.toIntOrNull() ?: 0
                    val end = parts.getOrNull(1)?.toIntOrNull()
                        ?: (mp4Bytes.size - 1).coerceAtMost(start + 1023)
                    val slice = mp4Bytes.copyOfRange(start, minOf(end + 1, mp4Bytes.size))
                    TinyHttpServer.Resp(
                        206,
                        "video/mp4",
                        slice,
                        mapOf(
                            "Content-Range" to "bytes $start-${start + slice.size - 1}/${mp4Bytes.size}",
                            "Accept-Ranges" to "bytes",
                        ),
                    )
                } else {
                    TinyHttpServer.Resp(200, "video/mp4", mp4Bytes)
                }
            }
        }
    }
}
