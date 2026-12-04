package com.einsphoton.omniboxcast.app

import com.einsphoton.omniboxcast.cast.Http
import java.net.InetSocketAddress
import java.net.Socket
import java.util.Collections
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * 自动发现局域网里的 OmniBox：扫 /24 的 7023 端口，再用首页标题确认是不是 OmniBox。
 * 电视上用遥控器输入 IP 太痛苦，这个是首屏体验的关键。
 */
object ServerFinder {

    fun find(prefix: String, callback: (List<String>) -> Unit) {
        Thread({
            val startedAt = System.currentTimeMillis()
            val open = Collections.synchronizedList(ArrayList<String>())
            val pool = Executors.newFixedThreadPool(24)
            try {
                for (i in 1..254) {
                    val host = "$prefix.$i"
                    pool.execute {
                        if (portOpen(host, 7023, 400)) open.add("http://$host:7023")
                    }
                }
                pool.shutdown()
                pool.awaitTermination(12, TimeUnit.SECONDS)
            } catch (_: Exception) {
            } finally {
                pool.shutdownNow()
            }

            val verified = ArrayList<String>()
            for (url in open) {
                if (looksLikeOmniBox(url)) verified.add(url)
                if (verified.size >= 6) break
            }
            callback(verified.sortedBy { it })
        }, "omnibox-server-finder").apply {
            isDaemon = true
            start()
        }
    }

    private fun portOpen(host: String, port: Int, timeoutMs: Int): Boolean {
        val socket = Socket()
        return try {
            socket.connect(InetSocketAddress(host, port), timeoutMs)
            true
        } catch (_: Exception) {
            false
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun looksLikeOmniBox(base: String): Boolean {
        return try {
            val text = Http.getText(
                "$base/",
                mapOf("user-agent" to "OmniBoxCast/1.0"),
                connectTimeoutMs = 2_000,
                readTimeoutMs = 2_000,
                limit = 128 * 1024,
            ) ?: return false
            val lower = text.lowercase()
            lower.contains("omnibox") || lower.contains("omni box") ||
                lower.contains("artplayer") || lower.contains("emby")
        } catch (_: Exception) {
            false
        }
    }
}
