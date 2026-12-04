package com.einsphoton.omniboxcast.cast

import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.Locale
import java.util.concurrent.Executors

class HttpRequest(
    val method: String,
    val path: String,
    val query: Map<String, String>,
    val headers: Map<String, String>,
    val body: ByteArray,
    val remote: String,
) {
    fun header(name: String): String? = headers[name.lowercase(Locale.US)]

    fun jsonBody(): JSONObject = try {
        if (body.isEmpty()) JSONObject() else JSONObject(String(body, Charsets.UTF_8))
    } catch (_: Exception) {
        JSONObject()
    }
}

/**
 * 一个请求的响应通道。所有响应都带 Connection: close，
 * 对老电视的 HTTP 栈最稳（它们对 keep-alive 的支持参差不齐）。
 */
class Exchange(val request: HttpRequest, private val socket: Socket) {
    private val out = BufferedOutputStream(socket.getOutputStream(), 64 * 1024)
    private var headerWritten = false

    fun sendBytes(
        status: Int,
        contentType: String,
        bytes: ByteArray,
        extra: Map<String, String> = emptyMap(),
    ) {
        if (headerWritten) return
        val headers = LinkedHashMap(extra)
        headers["content-type"] = contentType
        writeHead(status, headers, bytes.size.toLong())
        if (request.method != "HEAD" && bytes.isNotEmpty()) out.write(bytes)
        out.flush()
    }

    fun sendText(status: Int, text: String, contentType: String = "text/plain; charset=utf-8") {
        sendBytes(status, contentType, text.toByteArray(Charsets.UTF_8))
    }

    fun sendJson(status: Int, json: JSONObject) {
        sendBytes(status, "application/json; charset=utf-8", json.toString().toByteArray(Charsets.UTF_8))
    }

    fun sendEmpty(status: Int) {
        if (!headerWritten) writeHead(status, emptyMap(), 0)
    }

    fun stream(status: Int, headers: Map<String, String>, contentLength: Long?, input: InputStream?) {
        if (headerWritten) return
        writeHead(status, headers, contentLength)
        if (request.method == "HEAD" || input == null) return
        try {
            Streams.copy(input, out)
        } catch (e: IOException) {
            // 电视中途断开很常见，不用当错误上报
        }
    }

    private fun writeHead(status: Int, headers: Map<String, String>, contentLength: Long?) {
        headerWritten = true
        val merged = LinkedHashMap<String, String>()
        merged["access-control-allow-origin"] = "*"
        merged["access-control-allow-methods"] = "GET,POST,OPTIONS"
        merged["access-control-allow-headers"] = "content-type,range"
        merged["access-control-expose-headers"] = "content-range,content-length"
        merged["connection"] = "close"
        merged["cache-control"] = "no-store"
        for ((key, value) in headers) merged[key.lowercase(Locale.US)] = value
        if (contentLength != null && contentLength >= 0) merged["content-length"] = contentLength.toString()

        val builder = StringBuilder(256)
        builder.append("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n")
        for ((key, value) in merged) builder.append(key).append(": ").append(value).append("\r\n")
        builder.append("\r\n")
        out.write(builder.toString().toByteArray(Charsets.ISO_8859_1))
        out.flush()
    }

    internal fun finish() {
        try {
            out.flush()
        } catch (_: IOException) {
        }
        try {
            socket.close()
        } catch (_: IOException) {
        }
    }

    private fun reason(status: Int): String = when (status) {
        200 -> "OK"
        204 -> "No Content"
        206 -> "Partial Content"
        400 -> "Bad Request"
        404 -> "Not Found"
        405 -> "Method Not Allowed"
        409 -> "Conflict"
        410 -> "Gone"
        500 -> "Internal Server Error"
        502 -> "Bad Gateway"
        504 -> "Gateway Timeout"
        else -> "OK"
    }
}

class LocalHttpServer(
    private val preferredPort: Int,
    private val logger: Logger,
    private val router: (HttpRequest, Exchange) -> Unit,
) {
    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null
    private val executor = Executors.newCachedThreadPool { runnable ->
        Thread(runnable, "obx-http").apply { isDaemon = true }
    }

    @Volatile
    private var running = false

    var port: Int = preferredPort
        private set

    val isRunning: Boolean get() = running

    fun start(): Int {
        val socket = bind()
        serverSocket = socket
        port = socket.localPort
        running = true
        acceptThread = Thread({ acceptLoop() }, "obx-http-accept").apply {
            isDaemon = true
            start()
        }
        logger.info("投屏服务已启动 http://0.0.0.0:$port")
        return port
    }

    private fun bind(): ServerSocket {
        if (preferredPort <= 0) {
            return ServerSocket(0).apply { reuseAddress = true }
        }
        var last: IOException? = null
        for (candidate in preferredPort..(preferredPort + 9)) {
            try {
                return ServerSocket().apply {
                    reuseAddress = true
                    bind(InetSocketAddress(candidate))
                }
            } catch (e: IOException) {
                last = e
            }
        }
        throw last ?: IOException("无法绑定投屏服务端口")
    }

    private fun acceptLoop() {
        while (running) {
            val socket = try {
                serverSocket?.accept() ?: break
            } catch (e: IOException) {
                if (running) logger.warn("HTTP accept 失败: ${e.message}")
                break
            }
            executor.execute { handle(socket) }
        }
    }

    private fun handle(socket: Socket) {
        try {
            socket.soTimeout = 30_000
            socket.tcpNoDelay = true
            val input = BufferedInputStream(socket.getInputStream())
            val requestLine = readLine(input, 8 * 1024) ?: return
            val parts = requestLine.split(' ')
            if (parts.size < 2) return
            val method = parts[0].uppercase(Locale.US)
            val target = parts[1]

            val headers = LinkedHashMap<String, String>()
            var headerBytes = 0
            while (true) {
                val line = readLine(input, 16 * 1024) ?: break
                if (line.isEmpty()) break
                headerBytes += line.length
                if (headerBytes > 64 * 1024) break
                val index = line.indexOf(':')
                if (index <= 0) continue
                headers[line.substring(0, index).trim().lowercase(Locale.US)] = line.substring(index + 1).trim()
            }

            val contentLength = headers["content-length"]?.toIntOrNull() ?: 0
            val body = if (contentLength > 0) readAtMost(input, minOf(contentLength, MAX_BODY)) else ByteArray(0)

            var path = target
            var rawQuery = ""
            if (target.startsWith("http://", true) || target.startsWith("https://", true)) {
                val uri = java.net.URI(target)
                path = uri.rawPath ?: "/"
                rawQuery = uri.rawQuery ?: ""
            } else {
                val quest = target.indexOf('?')
                if (quest >= 0) {
                    path = target.substring(0, quest)
                    rawQuery = target.substring(quest + 1)
                }
            }

            val query = LinkedHashMap<String, String>()
            if (rawQuery.isNotEmpty()) {
                for (pair in rawQuery.split('&')) {
                    if (pair.isEmpty()) continue
                    val eq = pair.indexOf('=')
                    val key = if (eq >= 0) pair.substring(0, eq) else pair
                    val value = if (eq >= 0) pair.substring(eq + 1) else ""
                    query[decode(key)] = decode(value)
                }
            }

            val request = HttpRequest(
                method = method,
                path = path,
                query = query,
                headers = headers,
                body = body,
                remote = socket.inetAddress?.hostAddress ?: "",
            )
            val exchange = Exchange(request, socket)
            try {
                router(request, exchange)
            } catch (e: Exception) {
                logger.error("请求处理失败 ${request.method} ${request.path}: ${e.message}")
                try {
                    exchange.sendJson(500, JSONObject().put("ok", false).put("error", "internal error"))
                } catch (_: Exception) {
                }
            } finally {
                exchange.finish()
            }
        } catch (e: Exception) {
            logger.debug("HTTP 连接处理失败: ${e.message}")
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun readLine(input: InputStream, limit: Int): String? {
        val buffer = java.io.ByteArrayOutputStream(128)
        while (buffer.size() < limit) {
            val b = input.read()
            if (b < 0) return if (buffer.size() == 0) null else buffer.toString("ISO-8859-1")
            if (b == '\n'.code) break
            if (b != '\r'.code) buffer.write(b)
        }
        return buffer.toString("ISO-8859-1")
    }

    private fun readAtMost(input: InputStream, limit: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream(minOf(limit, 8 * 1024))
        val buffer = ByteArray(8192)
        var total = 0
        while (total < limit) {
            val n = input.read(buffer, 0, minOf(buffer.size, limit - total))
            if (n < 0) break
            out.write(buffer, 0, n)
            total += n
        }
        return out.toByteArray()
    }

    private fun decode(value: String): String = try {
        URLDecoder.decode(value, "UTF-8")
    } catch (_: Exception) {
        value
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        executor.shutdownNow()
        acceptThread?.interrupt()
    }

    companion object {
        private const val MAX_BODY = 2 * 1024 * 1024
    }
}
