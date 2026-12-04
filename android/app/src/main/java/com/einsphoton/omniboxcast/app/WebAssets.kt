package com.einsphoton.omniboxcast.app

import android.content.Context

/**
 * 投屏前端（web/cast.js + web/cast.css）在构建时被复制进 assets，
 * 这里直接读出来，由内置 HTTP 服务以 /cast.js、/cast.css 提供。
 * cast.css 后面拼上 Android 专用的大屏/遥控器样式。
 */
object WebAssets {
    fun provider(context: Context): (String) -> ByteArray? {
        val app = context.applicationContext
        return { path ->
            when (path) {
                "web/cast.js" -> read(app, "web/cast.js")
                "web/cast.css" -> {
                    val base = read(app, "web/cast.css") ?: ByteArray(0)
                    val extra = read(app, "web/cast-tv.css") ?: ByteArray(0)
                    base + "\n".toByteArray() + extra
                }

                else -> read(app, path)
            }
        }
    }

    fun castJs(context: Context): String? = read(context, "web/cast.js")?.toString(Charsets.UTF_8)

    fun tvNavJs(context: Context): String? = read(context, "web/tv-nav.js")?.toString(Charsets.UTF_8)

    fun readText(context: Context, path: String): String? =
        read(context, path)?.toString(Charsets.UTF_8)

    private fun read(context: Context, path: String): ByteArray? = try {
        context.assets.open(path).use { it.readBytes() }
    } catch (e: Exception) {
        AndroidLogger("OmniBoxAsset").debug("读取 asset 失败 $path: ${e.message}")
        null
    }
}
