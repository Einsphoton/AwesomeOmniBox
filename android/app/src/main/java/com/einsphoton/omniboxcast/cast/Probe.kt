package com.einsphoton.omniboxcast.cast

/**
 * 直连探测：用「电视的身份」试拉一次源站，判断电视能不能自己下载。
 *
 * 直连不通的典型原因：源站要 Referer/Cookie、地址是 127.0.0.1、分片单独签名。
 * 探测结果会缓存 2 分钟，避免每次点投屏都多花几百毫秒。
 */
class SourceProbe(private val config: CastConfig, private val logger: Logger) {

    private data class CacheEntry(val at: Long, val value: ProbeResult)

    private val cache = HashMap<String, CacheEntry>()

    fun inspect(
        url: String,
        headers: Map<String, String> = emptyMap(),
        timeoutMs: Int = config.probeTimeoutMs,
    ): ProbeResult {
        val now = System.currentTimeMillis()
        synchronized(cache) {
            val hit = cache[url]
            if (hit != null && now - hit.at < config.probeCacheMs) return hit.value
        }
        val value = runInspect(url, headers, timeoutMs)
        synchronized(cache) {
            cache[url] = CacheEntry(System.currentTimeMillis(), value)
            if (cache.size > 256) cache.remove(cache.keys.first())
        }
        logger.debug(
            (if (value.directOk) "可直连" else "不可直连") +
                (if (value.status != 0) " HTTP ${value.status}" else "") +
                " ${value.reason} ${url.take(120)}",
        )
        return value
    }

    private fun runInspect(url: String, headers: Map<String, String>, timeoutMs: Int): ProbeResult {
        val hlsHint = Urls.isPlaylistUrl(url)
        if (config.probeLoopback && Urls.isLoopbackUrl(url)) {
            return ProbeResult(
                url = url,
                finalUrl = url,
                status = 0,
                contentType = "",
                hls = hlsHint,
                directOk = false,
                needHeaders = false,
                reason = "地址指向本机回环（127.0.0.1/localhost），电视访问不到",
            )
        }

        val direct = fetch(url, emptyMap(), timeoutMs, readBody = true)
        if (direct.error == "timeout") {
            return ProbeResult(
                url = url,
                finalUrl = direct.finalUrl.ifBlank { url },
                status = 0,
                contentType = "",
                hls = hlsHint,
                directOk = false,
                needHeaders = false,
                reason = "源站响应超时",
            )
        }

        val hls = Urls.isPlaylistUrl(direct.finalUrl.ifBlank { url }) ||
            direct.contentType.contains("mpegurl", true) ||
            direct.contentType.contains("m3u", true) ||
            Urls.isPlaylistBody(direct.body)

        val base = ProbeResult(
            url = url,
            finalUrl = direct.finalUrl.ifBlank { url },
            status = direct.status,
            contentType = direct.contentType,
            hls = hls,
            directOk = false,
            needHeaders = false,
            reason = "",
        )

        if (direct.ok) {
            // 播放列表能取不代表分片能取：分片常常单独签名
            if (hls) {
                val child = Urls.firstMediaUri(direct.body, base.finalUrl)
                if (child.isNotEmpty()) {
                    val nested = fetch(child, emptyMap(), minOf(timeoutMs, 3_000), readBody = false)
                    if (!nested.ok) {
                        return base.copy(reason = "分片地址需要鉴权或已失效（HTTP ${if (nested.status == 0) "超时" else nested.status}）")
                    }
                }
            }
            return base.copy(directOk = true, reason = "源站可匿名访问，电视可直连")
        }

        // 直连被拒：只差 Referer / UA 的话，中转能救
        if (direct.status == 401 || direct.status == 403 || direct.status == 406 || direct.status == 412) {
            val retryHeaders = pickRetryHeaders(headers)
            if (retryHeaders.isNotEmpty()) {
                val retried = fetch(url, retryHeaders, timeoutMs, readBody = false)
                if (retried.ok) {
                    return base.copy(
                        status = retried.status,
                        contentType = retried.contentType.ifBlank { base.contentType },
                        needHeaders = true,
                        reason = "源站要求防盗链头（直连 HTTP ${direct.status}），走中转可以放",
                    )
                }
            }
        }

        return base.copy(
            reason = if (direct.status != 0) "源站返回 HTTP ${direct.status}" else "源站不可访问",
        )
    }

    private data class FetchOutcome(
        val ok: Boolean,
        val status: Int,
        val contentType: String,
        val finalUrl: String,
        val body: String,
        val error: String = "",
    )

    private fun fetch(
        url: String,
        extraHeaders: Map<String, String>,
        timeoutMs: Int,
        readBody: Boolean,
    ): FetchOutcome {
        val headers = LinkedHashMap<String, String>()
        headers["user-agent"] = config.tvUserAgent
        headers["accept"] = "*/*"
        headers["accept-encoding"] = "identity"
        headers["range"] = "bytes=0-${MAX_SNIFF - 1}"
        headers.putAll(extraHeaders)

        return try {
            Http.get(
                url,
                headers,
                connectTimeoutMs = minOf(timeoutMs, 5_000),
                readTimeoutMs = timeoutMs,
                maxRedirects = config.maxRedirects,
            ).use { result ->
                val body = if (readBody) {
                    String(Streams.readLimited(result.stream, MAX_SNIFF), Charsets.UTF_8)
                } else {
                    ""
                }
                FetchOutcome(
                    ok = result.status in 200..299,
                    status = result.status,
                    contentType = result.contentType,
                    finalUrl = result.finalUrl,
                    body = body,
                )
            }
        } catch (e: Exception) {
            FetchOutcome(
                ok = false,
                status = 0,
                contentType = "",
                finalUrl = url,
                body = "",
                error = if (Http.isTimeout(e)) "timeout" else (e.message ?: "fetch failed"),
            )
        }
    }

    companion object {
        private const val MAX_SNIFF = 64 * 1024

        private val RETRY_HEADERS = listOf("referer", "origin", "user-agent", "cookie")

        fun pickRetryHeaders(headers: Map<String, String>): Map<String, String> {
            val clean = sanitizeForwardHeaders(headers)
            val out = LinkedHashMap<String, String>()
            for (key in RETRY_HEADERS) clean[key]?.let { out[key] = it }
            return out
        }
    }
}
