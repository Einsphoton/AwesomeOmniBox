package com.einsphoton.omniboxcast.app

import android.content.Context
import com.einsphoton.omniboxcast.cast.CastConfig
import org.json.JSONArray

class Settings(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("omnibox_cast", Context.MODE_PRIVATE)

    var serverUrl: String
        get() = prefs.getString(KEY_SERVER, "") ?: ""
        set(value) = prefs.edit().putString(KEY_SERVER, value).apply()

    var port: Int
        get() = prefs.getInt(KEY_PORT, 7024).coerceIn(1024, 65535)
        set(value) = prefs.edit().putInt(KEY_PORT, value.coerceIn(1024, 65535)).apply()

    var preferDirect: Boolean
        get() = prefs.getBoolean(KEY_DIRECT, true)
        set(value) = prefs.edit().putBoolean(KEY_DIRECT, value).apply()

    var autoFallback: Boolean
        get() = prefs.getBoolean(KEY_FALLBACK, true)
        set(value) = prefs.edit().putBoolean(KEY_FALLBACK, value).apply()

    var lanScan: Boolean
        get() = prefs.getBoolean(KEY_LAN_SCAN, true)
        set(value) = prefs.edit().putBoolean(KEY_LAN_SCAN, value).apply()

    var tvCursor: Boolean
        get() = prefs.getBoolean(KEY_TV_CURSOR, true)
        set(value) = prefs.edit().putBoolean(KEY_TV_CURSOR, value).apply()

    /** 有些电视盒子不声明 Leanback 特性，可手动强制电视模式 */
    var forceTv: Boolean
        get() = prefs.getBoolean(KEY_FORCE_TV, false)
        set(value) = prefs.edit().putBoolean(KEY_FORCE_TV, value).apply()

    var recentServers: List<String>
        get() = readArray(KEY_RECENT)
        set(value) = writeArray(KEY_RECENT, value)

    var manualDevices: List<String>
        get() = readArray(KEY_MANUAL_DEVICES)
        set(value) = writeArray(KEY_MANUAL_DEVICES, value)

    fun addRecent(url: String) {
        val next = (listOf(url) + recentServers.filter { it != url }).take(6)
        recentServers = next
    }

    fun addManualDevice(descriptionUrl: String) {
        if (descriptionUrl.isBlank()) return
        val next = (manualDevices + descriptionUrl).distinct().take(32)
        manualDevices = next
    }

    fun toConfig(version: String): CastConfig = CastConfig(
        version = version,
        port = port,
        preferDirect = preferDirect,
        autoFallback = autoFallback,
        lanScan = lanScan,
        seedDevices = manualDevices,
    )

    private fun readArray(key: String): List<String> {
        val raw = prefs.getString(key, "[]") ?: "[]"
        return try {
            val array = JSONArray(raw)
            val out = ArrayList<String>(array.length())
            for (i in 0 until array.length()) {
                val value = array.optString(i, "")
                if (value.isNotBlank()) out.add(value)
            }
            out
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun writeArray(key: String, values: List<String>) {
        val array = JSONArray()
        values.forEach { array.put(it) }
        prefs.edit().putString(key, array.toString()).apply()
    }

    companion object {
        private const val KEY_SERVER = "server_url"
        private const val KEY_PORT = "cast_port"
        private const val KEY_DIRECT = "prefer_direct"
        private const val KEY_FALLBACK = "auto_fallback"
        private const val KEY_LAN_SCAN = "lan_scan"
        private const val KEY_TV_CURSOR = "tv_cursor"
        private const val KEY_FORCE_TV = "force_tv"
        private const val KEY_RECENT = "recent_servers"
        private const val KEY_MANUAL_DEVICES = "manual_devices"
    }
}
