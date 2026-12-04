package com.einsphoton.omniboxcast.app

import android.app.Application
import android.util.Log
import com.einsphoton.omniboxcast.cast.Logger

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        CastRuntime.init(this)
    }
}

class AndroidLogger(private val tag: String = "OmniBoxCast") : Logger {
    override fun debug(message: String) {
        Log.d(tag, message)
    }

    override fun info(message: String) {
        Log.i(tag, message)
    }

    override fun warn(message: String) {
        Log.w(tag, message)
    }

    override fun error(message: String) {
        Log.e(tag, message)
    }
}
