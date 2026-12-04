package com.einsphoton.omniboxcast.app

import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections

/**
 * 手机/电视盒子的局域网 IPv4。投屏中转地址必须用这个 IP，
 * 电视才访问得到；127.0.0.1 只对本机有效。
 */
object NetInfo {

    @Volatile
    private var cacheAt: Long = 0

    @Volatile
    private var cacheValue: String? = null

    fun lanIpv4(): String? {
        val now = System.currentTimeMillis()
        val cached = cacheValue
        if (cached != null && now - cacheAt < 5_000) return cached
        val value = compute()
        cacheValue = value
        cacheAt = now
        return value
    }

    fun base(port: Int): String? = lanIpv4()?.let { "http://$it:$port" }

    fun prefix(): String? = lanIpv4()?.let { ip ->
        val parts = ip.split('.')
        if (parts.size == 4) parts.take(3).joinToString(".") else null
    }

    private fun compute(): String? {
        val candidates = ArrayList<Pair<Int, String>>()
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
            for (networkInterface in Collections.list(interfaces)) {
                try {
                    if (!networkInterface.isUp || networkInterface.isLoopback) continue
                    val name = networkInterface.name.lowercase()
                    if (name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("rmnet")) continue
                    val priority = when {
                        name.startsWith("wlan") -> 0
                        name.startsWith("eth") -> 1
                        name.startsWith("ap") || name.startsWith("swlan") -> 2
                        name.startsWith("rndis") || name.startsWith("usb") -> 3
                        else -> 4
                    }
                    for (address in Collections.list(networkInterface.inetAddresses)) {
                        if (address is Inet4Address && !address.isLoopbackAddress &&
                            !address.isLinkLocalAddress && address.isSiteLocalAddress
                        ) {
                            address.hostAddress?.let { candidates.add(priority to it) }
                        }
                    }
                } catch (_: Exception) {
                }
            }
        } catch (_: Exception) {
            return null
        }
        return candidates.sortedBy { it.first }.firstOrNull()?.second
    }
}
