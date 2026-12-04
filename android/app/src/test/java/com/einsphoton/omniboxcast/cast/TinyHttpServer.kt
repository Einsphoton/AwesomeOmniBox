package com.einsphoton.omniboxcast.cast

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Locale

/**
 * 测试用极简 HTTP 服务。不用 com.sun.net.httpserver：
 * Android 单元测试的编译类路径里没有 JDK 的 jdk.httpserver 模块。
 */
class TinyHttpServer(private val handler: (Req) -> Resp) {

    data class Req(
        val method: String,
        val path: String,
        val headers: Map<String, String>,
        val body: ByteArray,
    ) {
        fun header(name: String): String? = headers[name.lowercase(Locale.US)]
    }

    data class Resp(
        val status: Int,
        val contentType: String,
        val body: ByteArray,
        val extra: Map<String, String> = emptyMap(),
    )

    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null

    var port: Int = 0
        private set

    fun start(): TinyHttpServer {
        val socket = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
        serverSocket = socket
        port = socket.localPort
        acceptThread = Thread({ acceptLoop() }, "tiny-http").apply {
            isDaemon = true
            start()
        }
        return this
    }

    fun stop() {
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        acceptThread?.interrupt()
    }

    private fun acceptLoop() {
        while (true) {
            val socket = try {
                serverSocket?.accept() ?: break
            } catch (_: Exception) {
                break
            }
            Thread({ serve(socket) }, "tiny-http-conn").apply {
                isDaemon = true
                start()
            }
        }
    }

    private fun serve(socket: Socket) {
        try {
            socket.soTimeout = 10_000
            val input = BufferedInputStream(socket.getInputStream())
            val requestLine = readLine(input) ?: return
            val parts = requestLine.split(' ')
            if (parts.size < 2) return
            val method = parts[0].uppercase(Locale.US)
            val target = parts[1]
            val path = target.substringBefore('?')
            val headers = LinkedHashMap<String, String>()
            while (true) {
                val line = readLine(input) ?: break
                if (line.isEmpty()) break
                val index = line.indexOf(':')
                if (index <= 0) continue
                headers[line.substring(0, index).trim().lowercase(Locale.US)] = line.substring(index + 1).trim()
            }
            val length = headers["content-length"]?.toIntOrNull() ?: 0
            val body = if (length > 0) readAtMost(input, length) else ByteArray(0)
            val resp = handler(Req(method, path, headers, body))
            val output: OutputStream = socket.getOutputStream()
            val head = StringBuilder()
            head.append("HTTP/1.1 ").append(resp.status).append(" OK\r\n")
            head.append("Content-Type: ").append(resp.contentType).append("\r\n")
            head.append("Content-Length: ").append(resp.body.size).append("\r\n")
            head.append("Connection: close\r\n")
            for ((key, value) in resp.extra) head.append(key).append(": ").append(value).append("\r\n")
            head.append("\r\n")
            output.write(head.toString().toByteArray(Charsets.ISO_8859_1))
            if (method != "HEAD") output.write(resp.body)
            output.flush()
        } catch (_: Exception) {
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun readLine(input: InputStream): String? {
        val buffer = ByteArrayOutputStream(128)
        while (true) {
            val b = input.read()
            if (b < 0) return if (buffer.size() == 0) null else buffer.toString("ISO-8859-1")
            if (b == '\n'.code) return buffer.toString("ISO-8859-1").trimEnd('\r')
            buffer.write(b)
            if (buffer.size() > 16 * 1024) return null
        }
    }

    private fun readAtMost(input: InputStream, limit: Int): ByteArray {
        val out = ByteArrayOutputStream(minOf(limit, 8192))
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
}
