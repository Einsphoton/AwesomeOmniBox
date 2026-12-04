package com.einsphoton.omniboxcast.cast

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.SocketTimeoutException

/**
 * SSDP 设备发现（UDP 组播 239.255.255.250:1900）。
 *
 * Android 上的坑：
 *  - 部分电视盒子的 Wi-Fi 驱动会丢组播，需要外层拿 WifiManager.MulticastLock；
 *  - 多网卡（有线 + 无线）时，从每个站点本地地址都发一轮，避免只走默认路由。
 */
class SsdpDiscovery(private val logger: Logger) {

    fun discover(
        targets: List<String> = DEFAULT_TARGETS,
        timeoutMs: Int = 5_000,
        all: Boolean = false,
    ): List<SsdpResponse> {
        val searchTargets = if (all) (targets + "ssdp:all").distinct() else targets
        val found = LinkedHashMap<String, SsdpResponse>()
        val sockets = ArrayList<DatagramSocket>()
        val group = InetAddress.getByName(SSDP_ADDR)

        try {
            val wildcard = MulticastSocket()
            wildcard.timeToLive = 2
            sockets.add(wildcard)

            for (address in localIpv4Addresses()) {
                try {
                    sockets.add(DatagramSocket(InetSocketAddress(address, 0)))
                } catch (e: Exception) {
                    logger.debug("SSDP 绑定网卡失败 ${address.hostAddress}: ${e.message}")
                }
            }

            fun sendRound() {
                for (target in searchTargets) {
                    val payload = buildSearch(target).toByteArray(Charsets.UTF_8)
                    for (socket in sockets) {
                        try {
                            socket.send(DatagramPacket(payload, payload.size, group, SSDP_PORT))
                        } catch (e: Exception) {
                            logger.debug("SSDP 发送失败: ${e.message}")
                        }
                    }
                }
            }

            val startedAt = System.currentTimeMillis()
            val deadline = startedAt + timeoutMs
            var round = 0
            var nextSendAt = startedAt
            val buffer = ByteArray(8192)

            while (System.currentTimeMillis() < deadline) {
                val now = System.currentTimeMillis()
                if (round < 3 && now >= nextSendAt) {
                    sendRound()
                    round += 1
                    nextSendAt = now + 700
                }
                for (socket in sockets) {
                    try {
                        socket.soTimeout = 180
                        val packet = DatagramPacket(buffer, buffer.size)
                        socket.receive(packet)
                        val text = String(packet.data, 0, packet.length, Charsets.UTF_8)
                        val response = parseResponse(text, packet.address?.hostAddress ?: "") ?: continue
                        val key = response.usn.ifEmpty { response.location }
                        found.putIfAbsent(key, response)
                    } catch (_: SocketTimeoutException) {
                        // 正常：下一轮再收
                    } catch (e: Exception) {
                        logger.debug("SSDP 接收失败: ${e.message}")
                    }
                }
            }
        } catch (e: Exception) {
            logger.warn("SSDP 搜索失败: ${e.message}")
        } finally {
            for (socket in sockets) {
                try {
                    socket.close()
                } catch (_: Exception) {
                }
            }
        }
        logger.debug("SSDP 收到 ${found.size} 条响应")
        return found.values.toList()
    }

    private fun buildSearch(st: String): String = buildString {
        append("M-SEARCH * HTTP/1.1\r\n")
        append("HOST: ").append(SSDP_ADDR).append(':').append(SSDP_PORT).append("\r\n")
        append("MAN: \"ssdp:discover\"\r\n")
        append("MX: 2\r\n")
        append("ST: ").append(st).append("\r\n")
        append("USER-AGENT: OmniBoxCast/1.0 UPnP/1.1\r\n")
        append("\r\n")
    }

    private fun parseResponse(text: String, ip: String): SsdpResponse? {
        if (!text.startsWith("HTTP/1.", ignoreCase = true) || !text.contains(" 200")) return null
        val lines = text.split(Regex("\\r?\\n"))
        val headers = LinkedHashMap<String, String>()
        for (line in lines.drop(1)) {
            val index = line.indexOf(':')
            if (index <= 0) continue
            headers[line.substring(0, index).trim().lowercase()] = line.substring(index + 1).trim()
        }
        val location = headers["location"] ?: return null
        return SsdpResponse(
            location = location,
            st = headers["st"] ?: "",
            usn = headers["usn"] ?: "",
            server = headers["server"] ?: "",
            ip = ip,
        )
    }

    private fun localIpv4Addresses(): List<InetAddress> {
        val result = ArrayList<InetAddress>()
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return result
            for (networkInterface in java.util.Collections.list(interfaces)) {
                try {
                    if (!networkInterface.isUp || networkInterface.isLoopback) continue
                    for (address in java.util.Collections.list(networkInterface.inetAddresses)) {
                        if (address is Inet4Address && !address.isLoopbackAddress &&
                            !address.isLinkLocalAddress && !address.isAnyLocalAddress
                        ) {
                            result.add(address)
                        }
                    }
                } catch (_: Exception) {
                }
            }
        } catch (_: Exception) {
        }
        return result.distinctBy { it.hostAddress ?: "" }.take(4)
    }

    companion object {
        const val SSDP_ADDR = "239.255.255.250"
        const val SSDP_PORT = 1900
        val DEFAULT_TARGETS = listOf(
            "urn:schemas-upnp-org:device:MediaRenderer:1",
            "urn:schemas-upnp-org:service:AVTransport:1",
        )
    }
}
