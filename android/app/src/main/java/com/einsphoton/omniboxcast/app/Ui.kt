package com.einsphoton.omniboxcast.app

import android.app.Activity
import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.widget.LinearLayout
import android.widget.TextView
import com.einsphoton.omniboxcast.R

object Ui {

    fun dp(context: Context, value: Float): Int =
        (value * context.resources.displayMetrics.density + 0.5f).toInt()

    fun isTelevision(context: Context): Boolean {
        if (context.getSharedPreferences("omnibox_cast", Context.MODE_PRIVATE).getBoolean("force_tv", false)) {
            return true
        }
        val packageManager = context.packageManager
        if (packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) return true
        if (packageManager.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN).not()) return true
        val manager = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        if (manager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION) return true
        return false
    }

    fun label(
        context: Context,
        text: String,
        sizeSp: Float,
        color: String = "#F3F6FB",
        bold: Boolean = false,
    ): TextView = TextView(context).apply {
        this.text = text
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        setTextColor(Color.parseColor(color))
        typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        includeFontPadding = false
    }

    fun button(
        context: Context,
        text: String,
        primary: Boolean,
        scale: Float = 1f,
        onClick: () -> Unit,
    ): TextView = TextView(context).apply {
        this.text = text
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f * scale)
        typeface = Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
        isClickable = true
        isFocusable = true
        setPadding(dp(context, 18f * scale), dp(context, 13f * scale), dp(context, 18f * scale), dp(context, 13f * scale))
        background = context.getDrawable(if (primary) R.drawable.bg_button_primary else R.drawable.bg_button_ghost)
        setTextColor(Color.parseColor(if (primary) "#06121A" else "#E8EEF7"))
        minHeight = dp(context, 48f * scale)
        setOnClickListener { onClick() }
    }

    fun card(context: Context, scale: Float, active: Boolean = false): LinearLayout = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        background = context.getDrawable(if (active) R.drawable.bg_card_active else R.drawable.bg_card)
        setPadding(dp(context, 18f * scale), dp(context, 16f * scale), dp(context, 18f * scale), dp(context, 16f * scale))
    }

    fun section(context: Context, text: String, scale: Float): TextView = label(context, text, 12f * scale, "#7D8799").apply {
        letterSpacing = 0.08f
        setPadding(0, 0, 0, dp(context, 8f * scale))
    }

    fun note(context: Context, text: String, scale: Float): TextView = label(context, text, 12f * scale, "#7D8799").apply {
        setLineSpacing(dp(context, 3f).toFloat(), 1f)
    }

    fun lp(width: Int, height: Int, topMarginDp: Float = 0f, context: Context? = null): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(width, height).apply {
            if (context != null) topMargin = dp(context, topMarginDp)
        }

    fun enterImmersive(activity: Activity) {
        val window = activity.window
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            val controller: WindowInsetsController? = window.insetsController
            controller?.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
            controller?.systemBarsBehavior =
                WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                    View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                )
        }
    }

    fun divider(context: Context, scale: Float): View = View(context).apply {
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(context, 1f)).apply {
            topMargin = dp(context, 14f * scale)
            bottomMargin = dp(context, 14f * scale)
        }
        setBackgroundColor(Color.parseColor("#232E3E"))
    }
}
