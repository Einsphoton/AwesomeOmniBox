package com.aurora.hub.cast

import android.util.Log
import com.aurora.hub.data.HubClient
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Tiny LAN control receiver. Media bytes never pass through this socket:
 * the sender posts a resolved direct URL, and ExoPlayer pulls it from source.
 */
class CastReceiver(
    private val port: Int = PORT,
    private val onCast: (CastRequest) -> Unit,
) {
    private val running = AtomicBoolean(false)
    private var server: ServerSocket? = null
    private var worker: Thread? = null

    fun start() {
        if (!running.compareAndSet(false, true)) return
        worker = thread(name = "aurora-cast", isDaemon = true) {
            try {
                val socket = ServerSocket()
                socket.reuseAddress = true
                socket.bind(InetSocketAddress("0.0.0.0", port))
                server = socket
                Log.i(TAG, "cast receiver listening on :$port")
                while (running.get()) {
                    val client = runCatching { socket.accept() }.getOrNull() ?: break
                    thread(name = "aurora-cast-conn", isDaemon = true) {
                        client.use { socket ->
                            runCatching { handle(socket) }
                                .onFailure { Log.w(TAG, "cast connection failed: ${it.message}") }
                        }
                    }
                }
            } catch (error: Throwable) {
                Log.w(TAG, "cast receiver stopped: ${error.message}")
            }
        }
    }

    fun stop() {
        running.set(false)
        runCatching { server?.close() }
        server = null
    }

    private fun handle(socket: Socket) {
        socket.soTimeout = 5000
        val input = BufferedReader(InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))
        val requestLine = input.readLine() ?: return
        val parts = requestLine.split(" ")
        val method = parts.getOrNull(0).orEmpty()
        val path = parts.getOrNull(1)?.substringBefore('?').orEmpty()
        var contentLength = 0
        while (true) {
            val line = input.readLine() ?: break
            if (line.isEmpty()) break
            if (line.startsWith("Content-Length:", ignoreCase = true)) {
                contentLength = line.substringAfter(':').trim().toIntOrNull() ?: 0
            }
        }

        if (method == "OPTIONS") {
            respond(socket.getOutputStream(), 204, "")
            return
        }
        if (method == "GET" && path == "/health") {
            respond(socket.getOutputStream(), 200, """{"ok":true,"name":"Aurora TV","port":$port}""")
            return
        }
        if (method != "POST" || path != "/cast") {
            respond(socket.getOutputStream(), 404, """{"ok":false,"error":"not found"}""")
            return
        }

        val bodyChars = CharArray(contentLength.coerceAtMost(256 * 1024))
        var offset = 0
        while (offset < bodyChars.size) {
            val read = input.read(bodyChars, offset, bodyChars.size - offset)
            if (read <= 0) break
            offset += read
        }
        val body = String(bodyChars, 0, offset)
        val request = runCatching { HubClient.gson.fromJson(body, CastRequest::class.java) }.getOrNull()
        if (request == null || !request.url.startsWith("http")) {
            respond(socket.getOutputStream(), 400, """{"ok":false,"error":"invalid cast payload"}""")
            return
        }
        Log.i(TAG, "cast request: ${request.title} ${request.url.take(80)}")
        onCast(request)
        Log.i(TAG, "cast dispatched, responding")
        respond(socket.getOutputStream(), 200, """{"ok":true,"device":"aurora-tv"}""")
        Log.i(TAG, "cast response sent")
    }

    private fun respond(output: OutputStream, status: Int, body: String) {
        val bytes = body.toByteArray(StandardCharsets.UTF_8)
        val reason = when (status) {
            200 -> "OK"
            204 -> "No Content"
            400 -> "Bad Request"
            else -> "Not Found"
        }
        val head = buildString {
            append("HTTP/1.1 $status $reason\r\n")
            append("Content-Type: application/json; charset=utf-8\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Access-Control-Allow-Methods: GET,POST,OPTIONS\r\n")
            append("Access-Control-Allow-Headers: Content-Type\r\n")
            append("Connection: close\r\n")
            append("Content-Length: ${bytes.size}\r\n\r\n")
        }
        output.write(head.toByteArray(StandardCharsets.UTF_8))
        output.write(bytes)
        output.flush()
        Log.i(TAG, "response bytes=${bytes.size}")
    }

    companion object {
        private const val TAG = "AuroraCast"
        const val PORT = 8898
    }
}
