package com.einsphoton.omniboxcast.app

import android.content.Context
import android.net.wifi.WifiManager
import com.einsphoton.omniboxcast.BuildConfig
import com.einsphoton.omniboxcast.cast.CastEngine

/**
 * 单例：持有投屏引擎（本地 HTTP 服务 + DLNA）。
 * Activity 和前台 Service 共用同一个引擎，避免端口/会话各开一份。
 */
object CastRuntime {
    private val lock = Any()

    private var initialized = false

    lateinit var settings: Settings
        private set

    @Volatile
    var engine: CastEngine? = null
        private set

    @Volatile
    var lastError: String? = null
        private set

    fun init(context: Context) {
        if (initialized) return
        synchronized(lock) {
            if (initialized) return
            settings = Settings(context.applicationContext)
            initialized = true
        }
    }

    fun ensureStarted(context: Context): CastEngine {
        init(context)
        engine?.takeIf { it.running }?.let { return it }
        synchronized(lock) {
            engine?.takeIf { it.running }?.let { return it }
            engine?.let {
                try {
                    it.stop()
                } catch (_: Exception) {
                }
            }
            val app = context.applicationContext
            val created = CastEngine(
                config = settings.toConfig(BuildConfig.VERSION_NAME),
                logger = AndroidLogger("OmniBoxCast"),
                assetProvider = WebAssets.provider(app),
                publicBaseProvider = { lanBase(app) },
                initialManualDevices = settings.manualDevices,
                onManualDevice = { settings.addManualDevice(it) },
            )
            try {
                created.start()
                lastError = null
                MulticastLockHolder.acquire(app)
            } catch (e: Exception) {
                lastError = e.message
            }
            engine = created
            return created
        }
    }

    /** 改设置后重建引擎（换端口 / 直连策略 / 中转策略都需要） */
    fun restart(context: Context) {
        MulticastLockHolder.release()
        synchronized(lock) {
            engine?.let {
                try {
                    it.stop()
                } catch (_: Exception) {
                }
            }
            engine = null
        }
        ensureStarted(context)
    }

    fun lanBase(context: Context): String? {
        init(context)
        val port = engine?.port ?: settings.port
        return NetInfo.base(port)
    }

    fun serviceUrl(context: Context): String {
        val port = engine?.port ?: settings.port
        return lanBase(context) ?: "http://127.0.0.1:$port"
    }

    fun shutdown() {
        MulticastLockHolder.release()
        synchronized(lock) {
            engine?.let {
                try {
                    it.stop()
                } catch (_: Exception) {
                }
            }
            engine = null
        }
    }
}


/** 部分电视盒子的 Wi-Fi 驱动默认过滤组播包，拿住 MulticastLock 才能稳定收到 SSDP */
private object MulticastLockHolder {
    private var lock: WifiManager.MulticastLock? = null

    fun acquire(context: Context) {
        if (lock?.isHeld == true) return
        try {
            val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
            lock = wifi.createMulticastLock("omnibox-cast").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Exception) {
        }
    }

    fun release() {
        try {
            lock?.release()
        } catch (_: Exception) {
        }
        lock = null
    }
}
