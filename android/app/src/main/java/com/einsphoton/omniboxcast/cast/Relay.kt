package com.einsphoton.omniboxcast.cast

import java.io.InputStream
import java.net.URLEncoder

/**
 * 中转层：把播放地址包装成本机的 /r/<token>/<hint>，由本机带着 UA / Referer 去源站取。
 * 源站防盗链、分片单独签名、地址回环时，直连不通，中转兜底。
 */
class Relay(
    private val config: CastConfig,
    private val codec: TokenCodec,
    private val logger: Logger,
) {
    fun tokenFor(url: String, headers: Map<String, String>): String = codec.create(url, headers)

    fun urlFor(base: String, url: String, headers: Map<String, String>): String {
        val token = codec.create(url, headers)
        return "${base.trimEnd('/')}/r/$token/${encodePathHint(Urls.pathHint(url))}"
    }

    /** 投屏实际下发的地址：hint 带上扩展名，部分电视靠它判断容器格式 */
    fun targetUrlFor(base: String, url: String, headers: Map<String, String>, mime: String): String {
        val token = codec.create(url, headers)
        val hint = Urls.ensureExtension(Urls.pathHint(url), mime)
        return "${base.trimEnd('/')}/r/$token/${encodePathHint(hint)}"
    }

    fun resolve(token: String): TokenCodec.Payload? = codec.resolve(token)

    fun handle(request: HttpRequest, exchange: Exchange, token: String, publicBase: String) {
        val entry = codec.resolve(token)
        if (entry == null) {
            exchange.sendText(410, "投屏链接已失效，请重新投屏。")
            return
        }

        var upstream: HttpResult? = null
        try {
            val headers = buildUpstreamHeaders(entry.url, entry.headers)
            request.header("range")?.takeIf { it.isNotBlank() }?.let { headers["range"] = it }
            upstream = Http.get(
                entry.url,
                headers,
                connectTimeoutMs = 8_000,
                readTimeoutMs = 25_000,
                maxRedirects = config.maxRedirects,
            )

            if (upstream.status !in 200..299 && upstream.status != 206) {
                logger.warn("上游返回异常 ${upstream.status} ${entry.url.take(140)}")
                exchange.sendText(if (upstream.status == 404) 404 else 502, "源站返回 ${upstream.status}")
                return
            }

            val playlistUrl = upstream.finalUrl.ifBlank { entry.url }
            if (Urls.isPlaylistUrl(playlistUrl, upstream.contentType)) {
                val text = upstream.text(4 * 1024 * 1024)
                servePlaylist(request, exchange, text, playlistUrl, publicBase, entry.headers)
                return
            }

            val range = request.header("range")
            val sniffable = range.isNullOrBlank() &&
                upstream.contentLength in 1..(512L * 1024L)
            if (sniffable) {
                val bytes = upstream.bytes(512 * 1024)
                val text = String(bytes, Charsets.UTF_8)
                if (Urls.isPlaylistBody(text)) {
                    servePlaylist(request, exchange, text, playlistUrl, publicBase, entry.headers)
                } else {
                    exchange.sendBytes(
                        upstream.status,
                        upstream.contentType.ifBlank { "application/octet-stream" },
                        bytes,
                        passThroughHeaders(upstream),
                    )
                }
                return
            }

            exchange.stream(
                upstream.status,
                passThroughHeaders(upstream).plus("content-type" to upstream.contentType.ifBlank { "application/octet-stream" }),
                upstream.contentLength.takeIf { it >= 0 },
                upstream.stream,
            )
        } catch (e: Exception) {
            val reason = if (Http.isTimeout(e)) "超时" else (e.message ?: "未知错误")
            logger.warn("中转失败 $reason ${entry.url.take(140)}")
            exchange.sendText(504, "拉取源站超时或失败")
        } finally {
            upstream?.close()
        }
    }

    fun buildUpstreamHeaders(targetUrl: String, extra: Map<String, String>): MutableMap<String, String> {
        val headers = LinkedHashMap<String, String>()
        headers["user-agent"] = config.userAgent
        headers["accept"] = "*/*"
        headers["accept-encoding"] = "identity"
        headers["accept-language"] = "zh-CN,zh;q=0.9,en;q=0.8"
        headers.putAll(sanitizeForwardHeaders(extra))
        if (!headers.containsKey("referer")) {
            val origin = try {
                val url = java.net.URL(targetUrl)
                "${url.protocol}://${url.authority}/"
            } catch (_: Exception) {
                ""
            }
            val referer = config.referer.ifBlank { origin }
            if (referer.isNotBlank()) headers["referer"] = referer
        }
        return headers
    }

    private fun servePlaylist(
        request: HttpRequest,
        exchange: Exchange,
        text: String,
        playlistUrl: String,
        publicBase: String,
        headers: Map<String, String>,
    ) {
        if (!Urls.isPlaylistBody(text)) {
            val bytes = text.toByteArray(Charsets.UTF_8)
            exchange.sendBytes(200, "application/octet-stream", bytes)
            return
        }
        val rewritten = rewritePlaylist(text, playlistUrl, publicBase, headers)
        val bytes = rewritten.toByteArray(Charsets.UTF_8)
        logger.debug("重写播放列表 ${playlistUrl.take(120)} ${bytes.size}B")
        exchange.sendBytes(
            200,
            "application/vnd.apple.mpegurl",
            bytes,
            mapOf("cache-control" to "no-cache"),
        )
    }

    /** 重写 m3u8：所有子资源换成中转地址（相对路径以最终 URL 为基准） */
    fun rewritePlaylist(text: String, playlistUrl: String, publicBase: String, headers: Map<String, String>): String {
        val uriAttr = Regex("URI=\"([^\"]*)\"")
        val out = ArrayList<String>()
        for (raw in text.split('\n')) {
            val line = raw.trim()
            if (line.isEmpty()) {
                out.add(raw)
                continue
            }
            if (line.startsWith("#")) {
                if (line.startsWith("#EXT") && line.contains("URI=\"")) {
                    out.add(
                        uriAttr.replace(line) { match ->
                            val uri = match.groupValues[1]
                            if (uri.isEmpty()) {
                                "URI=\"\""
                            } else {
                                "URI=\"${urlFor(publicBase, Urls.resolve(playlistUrl, uri), headers)}\""
                            }
                        },
                    )
                } else {
                    out.add(raw)
                }
                continue
            }
            out.add(urlFor(publicBase, Urls.resolve(playlistUrl, line), headers))
        }
        return out.joinToString("\n")
    }

    private fun passThroughHeaders(upstream: HttpResult): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        for (key in listOf(
            "content-type", "content-length", "content-range", "accept-ranges",
            "last-modified", "etag", "cache-control",
        )) {
            upstream.headers[key]?.takeIf { it.isNotEmpty() }?.let { out[key] = it }
        }
        if (upstream.headers.containsKey("content-encoding")) out.remove("content-length")
        out["access-control-allow-origin"] = "*"
        out["cache-control"] = out["cache-control"] ?: "public, max-age=60"
        return out
    }

    private fun encodePathHint(hint: String): String =
        try {
            URLEncoder.encode(hint, "UTF-8")
        } catch (_: Exception) {
            hint
        }

    @Suppress("unused")
    private fun InputStream.drain() {
        Streams.readLimited(this, 64 * 1024)
    }
}
