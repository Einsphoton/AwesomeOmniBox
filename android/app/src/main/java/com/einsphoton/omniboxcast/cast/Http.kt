package com.einsphoton.omniboxcast.cast

import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL

/** 一次 HTTP 响应；调用方负责 close()，流式响应不要提前读走 body。 */
class HttpResult(
    val status: Int,
    val finalUrl: String,
    val contentType: String,
    val contentLength: Long,
    val headers: Map<String, String>,
    val stream: InputStream?,
    private val connection: HttpURLConnection,
) : Closeable {

    fun bytes(limit: Int = 8 * 1024 * 1024): ByteArray = Streams.readLimited(stream, limit)

    fun text(limit: Int = 512 * 1024): String {
        val bytes = bytes(limit)
        val charset = header("content-type")
            ?.let { Regex("charset=([\\w\\-]+)", RegexOption.IGNORE_CASE).find(it)?.groupValues?.get(1) }
            ?.let { runCatching { java.nio.charset.Charset.forName(it) }.getOrNull() }
            ?: Charsets.UTF_8
        return String(bytes, charset)
    }

    fun header(name: String): String? = headers[name.lowercase()]

    override fun close() {
        try {
            stream?.close()
        } catch (_: IOException) {
        }
        connection.disconnect()
    }
}

object Streams {
    fun readLimited(input: InputStream?, limit: Int): ByteArray {
        if (input == null) return ByteArray(0)
        val out = ByteArrayOutputStream(minOf(limit, 16 * 1024))
        val buffer = ByteArray(16 * 1024)
        var total = 0
        while (total < limit) {
            val n = input.read(buffer, 0, minOf(buffer.size, limit - total))
            if (n < 0) break
            out.write(buffer, 0, n)
            total += n
        }
        return out.toByteArray()
    }

    /** 流式拷贝，返回写入字节数；IOException 由调用方处理 */
    fun copy(input: InputStream, output: java.io.OutputStream): Long {
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
            val n = try {
                input.read(buffer)
            } catch (e: IOException) {
                break
            }
            if (n < 0) break
            output.write(buffer, 0, n)
            total += n
        }
        output.flush()
        return total
    }
}

object Http {
    /**
     * 发一个 GET 请求，手动跟随 30x（保留请求头，最多 maxRedirects 跳）。
     * 不自动解压：投屏链路要求原样透传，压缩会破坏 Content-Length。
     */
    fun get(
        url: String,
        headers: Map<String, String> = emptyMap(),
        connectTimeoutMs: Int = 8_000,
        readTimeoutMs: Int = 25_000,
        maxRedirects: Int = 5,
    ): HttpResult {
        var current = url
        var redirects = 0
        while (true) {
            var connection: HttpURLConnection? = null
            try {
                connection = URL(current).openConnection() as HttpURLConnection
                connection.instanceFollowRedirects = false
                connection.requestMethod = "GET"
                connection.connectTimeout = connectTimeoutMs
                connection.readTimeout = readTimeoutMs
                connection.useCaches = false
                connection.setRequestProperty("Accept-Encoding", "identity")
                for ((key, value) in headers) {
                    if (key.equals("accept-encoding", true)) continue
                    connection.setRequestProperty(key, value)
                }
                connection.connect()

                val status = connection.responseCode
                if (status in intArrayOf(301, 302, 303, 307, 308)) {
                    val location = connection.getHeaderField("Location")
                    connection.disconnect()
                    connection = null
                    redirects += 1
                    if (location.isNullOrBlank() || redirects > maxRedirects) {
                        throw IOException("redirect limit exceeded")
                    }
                    current = Urls.resolve(current, location)
                    continue
                }

                val stream = try {
                    if (status >= 400) connection.errorStream else connection.inputStream
                } catch (e: IOException) {
                    null
                }
                val headerMap = LinkedHashMap<String, String>()
                for ((key, values) in connection.headerFields) {
                    if (key == null) continue
                    headerMap[key.lowercase()] = values.firstOrNull() ?: ""
                }
                val length = headerMap["content-length"]?.toLongOrNull() ?: -1L
                return HttpResult(
                    status = status,
                    finalUrl = current,
                    contentType = headerMap["content-type"] ?: "",
                    contentLength = length,
                    headers = headerMap,
                    stream = stream,
                    connection = connection,
                )
            } catch (e: Exception) {
                connection?.disconnect()
                throw e
            }
        }
    }

    fun getText(
        url: String,
        headers: Map<String, String> = emptyMap(),
        connectTimeoutMs: Int = 5_000,
        readTimeoutMs: Int = 8_000,
        limit: Int = 512 * 1024,
    ): String? {
        return try {
            get(url, headers, connectTimeoutMs, readTimeoutMs).use { result ->
                if (result.status !in 200..299) null else result.text(limit)
            }
        } catch (_: Exception) {
            null
        }
    }

    fun isTimeout(e: Throwable): Boolean =
        e is SocketTimeoutException || e.cause is SocketTimeoutException || e.message?.contains("timed out") == true
}
