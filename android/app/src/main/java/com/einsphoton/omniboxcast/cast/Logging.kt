package com.einsphoton.omniboxcast.cast

/**
 * 极简日志接口：核心投屏代码不依赖 Android，单元测试里能直接跑在 JVM 上。
 */
interface Logger {
    fun debug(message: String) {}
    fun info(message: String) {}
    fun warn(message: String) {}
    fun error(message: String) {}
}

object NoopLogger : Logger

fun Logger.child(tag: String): Logger = this
