package com.einsphoton.omniboxcast.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import com.einsphoton.omniboxcast.MainActivity
import com.einsphoton.omniboxcast.R

/**
 * 前台服务：保证投屏中转在 App 切后台/息屏时不被系统回收。
 * 通知栏里可以直接停止投屏。
 */
class CastService : Service() {

    private val handler = Handler(Looper.getMainLooper())
    private val refresh = object : Runnable {
        override fun run() {
            updateNotification()
            handler.postDelayed(this, 5_000)
        }
    }

    override fun onCreate() {
        super.onCreate()
        createChannel()
        CastRuntime.init(this)
        try {
            CastRuntime.ensureStarted(this)
        } catch (_: Exception) {
            // 端口被占用等情况会记录在引擎 startError 里，首页会展示
        }
        startForegroundCompat()
        handler.post(refresh)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_CAST -> {
                Thread {
                    try {
                        CastRuntime.engine?.stopCasting()
                    } catch (_: Exception) {
                    }
                    handler.post { updateNotification() }
                }.start()
            }
        }
        return START_NOT_STICKY
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < 26) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(CHANNEL_ID, "投屏服务", NotificationManager.IMPORTANCE_LOW).apply {
            description = "保持局域网投屏服务运行"
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun startForegroundCompat() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotification() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        try {
            manager.notify(NOTIFICATION_ID, buildNotification())
        } catch (_: Exception) {
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            1,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            pendingFlags(),
        )
        val stopIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, CastService::class.java).setAction(ACTION_STOP_CAST),
            pendingFlags(),
        )

        val session = CastRuntime.engine?.currentSession
        val title = if (session != null) "正在投屏到「${session.deviceName}」" else "OmniBox 投屏服务运行中"
        val text = if (session != null) {
            "${session.modeLabel} · ${CastRuntime.serviceUrl(this)}"
        } else {
            "局域网地址 ${CastRuntime.serviceUrl(this)}"
        }

        val builder = if (Build.VERSION.SDK_INT >= 26) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)
        }
        return builder
            .setSmallIcon(R.drawable.ic_stat_cast)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(0, "停止投屏", stopIntent)
            .build()
    }

    private fun pendingFlags(): Int {
        var flags = PendingIntent.FLAG_UPDATE_CURRENT
        if (Build.VERSION.SDK_INT >= 23) flags = flags or PendingIntent.FLAG_IMMUTABLE
        return flags
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        CastRuntime.shutdown()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_STOP_CAST = "com.einsphoton.omniboxcast.STOP_CAST"
        private const val CHANNEL_ID = "omnibox_cast_service"
        private const val NOTIFICATION_ID = 0x0CA5
    }
}
