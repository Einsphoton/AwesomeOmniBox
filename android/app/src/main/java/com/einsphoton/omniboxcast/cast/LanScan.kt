package com.einsphoton.omniboxcast.cast

import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * 局域网 TCP 扫描兜底：SSDP 组播被路由器/盒子驱动挡掉时，
 * 按 /24 扫常见 UPnP 端口，找到端口后再拉 /description.xml。
 */
object LanScan {

    private val PRIVATE_V4 = Regex(
        "^(10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|192\\.168\\.\\d{1,3}\\.\\d{1,3}|" +
            "172\\.(1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3})$",
    )

    fun isPrivateIPv4(host: String): Boolean = PRIVATE_V4.matches(host)

    fun lanPrefixFromBase(base: String): String {
        return try {
            val host = java.net.URL(base).host ?: return ""
            if (!isPrivateIPv4(host)) return ""
            host.split('.').take(3).joinToString(".")
        } catch (_: Exception) {
            ""
        }
    }

    fun scan(
        prefix: String,
        ports: List<Int> = listOf(39520, 49152, 49153, 49154, 9197, 8080),
        timeoutMs: Int = 450,
        concurrency: Int = 48,
        logger: Logger = NoopLogger,
    ): List<DlnaDevice> {
        if (prefix.isBlank()) return emptyList()
        val startedAt = System.currentTimeMillis()
        val budget = 12_000L
        val ordered = ports.distinct()
        val phases = listOf(
            ordered.take(1),
            ordered.drop(1).take(2),
            ordered.drop(3),
        ).filter { it.isNotEmpty() }

        val devices = ArrayList<DlnaDevice>()
        val seen = HashSet<String>()

        for (phase in phases) {
            if (System.currentTimeMillis() - startedAt > budget) {
                logger.info("局域网扫描超出时间预算，提前结束")
                break
            }
            val phaseStarted = System.currentTimeMillis()
            val open = probePhase(prefix, phase, timeoutMs, concurrency, startedAt, budget)
            logger.info("局域网扫描端口 ${phase.joinToString(",")}：开放 ${open.size} 个（${System.currentTimeMillis() - phaseStarted}ms）")
            if (open.isEmpty()) continue

            for ((host, port) in open.take(32)) {
                var foundForHost = false
                for (path in listOf("/description.xml", "/rootDesc.xml")) {
                    if (foundForHost) break
                    val list = DeviceDescription.fetch("http://$host:$port$path", 4_000, logger)
                    for (device in list) {
                        if (device.avTransport == null || seen.contains(device.id)) continue
                        seen.add(device.id)
                        devices.add(device)
                        foundForHost = true
                    }
                }
            }
            if (devices.isNotEmpty()) break
        }

        logger.info("局域网扫描发现 ${devices.size} 台可投屏设备（${System.currentTimeMillis() - startedAt}ms）")
        return devices
    }

    private fun probePhase(
        prefix: String,
        ports: List<Int>,
        timeoutMs: Int,
        concurrency: Int,
        startedAt: Long,
        budget: Long,
    ): List<Pair<String, Int>> {
        val targets = ArrayList<Pair<String, Int>>(254 * ports.size)
        for (i in 1..254) for (port in ports) targets.add("$prefix.$i" to port)

        val open = java.util.Collections.synchronizedList(ArrayList<Pair<String, Int>>())
        val cursor = AtomicInteger(0)
        val workers = minOf(concurrency, targets.size).coerceAtLeast(1)
        val pool = Executors.newFixedThreadPool(workers)
        try {
            repeat(workers) {
                pool.execute {
                    while (true) {
                        if (System.currentTimeMillis() - startedAt > budget) return@execute
                        val index = cursor.getAndIncrement()
                        if (index >= targets.size) return@execute
                        val (host, port) = targets[index]
                        if (probePort(host, port, timeoutMs)) open.add(host to port)
                    }
                }
            }
            pool.shutdown()
            pool.awaitTermination((budget + 2_000), TimeUnit.MILLISECONDS)
        } finally {
            pool.shutdownNow()
        }
        return open.toList()
    }

    private fun probePort(host: String, port: Int, timeoutMs: Int): Boolean {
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
}
