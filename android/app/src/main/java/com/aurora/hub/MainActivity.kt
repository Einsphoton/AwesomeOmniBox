package com.aurora.hub

import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.aurora.hub.ui.phone.PhoneApp
import com.aurora.hub.ui.theme.AuroraTheme
import com.aurora.hub.cast.CastBus
import com.aurora.hub.cast.CastReceiver
import com.aurora.hub.ui.common.AppUpdatePrompt
import com.aurora.hub.ui.tv.TvApp

class MainActivity : ComponentActivity() {
    private val viewModel: AppViewModel by viewModels()
    private var castReceiver: CastReceiver? = null

    private fun isTelevision(): Boolean {
        val uiMode = resources.configuration.uiMode and Configuration.UI_MODE_TYPE_MASK
        return uiMode == Configuration.UI_MODE_TYPE_TELEVISION ||
            packageManager.hasSystemFeature("android.software.leanback") ||
            packageManager.hasSystemFeature("android.hardware.type.television")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val tv = isTelevision() && !intent.getBooleanExtra("aurora_phone", false)
        requestedOrientation = if (tv) {
            ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        if (tv) {
            controller.hide(WindowInsetsCompat.Type.systemBars())
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        } else {
            controller.isAppearanceLightStatusBars = false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                window.navigationBarDividerColor = 0
            }
        }
        if (tv) {
            castReceiver = CastReceiver(onCast = { request -> CastBus.emit(request) }).also { it.start() }
            viewModel.startCastRegistration(true)
        }
        setContent {
            AuroraTheme(tv = tv) {
                if (tv) {
                    TvApp(viewModel)
                } else {
                    PhoneApp(viewModel)
                }
                AppUpdatePrompt(viewModel, tv)
            }
        }
    }

    override fun onDestroy() {
        castReceiver?.stop()
        castReceiver = null
        viewModel.stopCastRegistration()
        super.onDestroy()
    }
}
