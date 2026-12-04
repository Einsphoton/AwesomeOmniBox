package com.einsphoton.omniboxcast.app

import android.app.Activity
import android.app.AlertDialog
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.einsphoton.omniboxcast.R

/**
 * 投屏设置：直连策略、自动回退、局域网扫描、电视指针、端口。
 * 修改端口会重启本地投屏服务，正在投屏的会话会被中断。
 */
object SettingsDialog {

    fun show(activity: Activity, onSaved: () -> Unit) {
        val settings = CastRuntime.settings
        val scale = if (Ui.isTelevision(activity)) 1.25f else 1f

        val column = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(Ui.dp(activity, 20f), Ui.dp(activity, 8f), Ui.dp(activity, 20f), 0)
        }

        val direct = checkBox(
            activity,
            "优先直连源站（电视自己下载，最快）",
            settings.preferDirect,
            scale,
        )
        val fallback = checkBox(
            activity,
            "直连没开播时自动改用中转",
            settings.autoFallback,
            scale,
        )
        val lanScan = checkBox(
            activity,
            "搜不到设备时扫描局域网端口",
            settings.lanScan,
            scale,
        )
        val cursor = checkBox(
            activity,
            "电视遥控器指针（方向键移动，OK 点击）",
            settings.tvCursor,
            scale,
        )
        val forceTv = checkBox(
            activity,
            "强制电视模式（电视盒子识别不出时打开）",
            settings.forceTv,
            scale,
        )

        val portLabel = Ui.label(activity, "投屏服务端口", 13f * scale, "#8D96A8")
        val portInput = EditText(activity).apply {
            setText(settings.port.toString())
            inputType = InputType.TYPE_CLASS_NUMBER
            setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15f * scale)
            setTextColor(android.graphics.Color.parseColor("#F3F6FB"))
            setHintTextColor(android.graphics.Color.parseColor("#5E6879"))
            background = activity.getDrawable(R.drawable.bg_input)
            setPadding(Ui.dp(activity, 14f), Ui.dp(activity, 10f), Ui.dp(activity, 14f), Ui.dp(activity, 10f))
        }

        val tip = Ui.label(
            activity,
            "端口改动会重启投屏服务；请确保 7024（或自定义端口）没有被占用。",
            11.5f * scale,
            "#6E7789",
        ).apply {
            setPadding(0, Ui.dp(activity, 10f), 0, 0)
        }

        column.addView(direct)
        column.addView(fallback)
        column.addView(lanScan)
        column.addView(cursor)
        column.addView(forceTv)
        column.addView(
            portLabel,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { topMargin = Ui.dp(activity, 14f) },
        )
        column.addView(
            portInput,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { topMargin = Ui.dp(activity, 6f) },
        )
        column.addView(tip)

        val scroll = ScrollView(activity).apply { addView(column) }

        AlertDialog.Builder(activity, R.style.Theme_OmniBoxCast_Dialog)
            .setTitle("投屏设置")
            .setView(scroll)
            .setPositiveButton("保存") { _, _ ->
                settings.preferDirect = direct.isChecked
                settings.autoFallback = fallback.isChecked
                settings.lanScan = lanScan.isChecked
                settings.tvCursor = cursor.isChecked
                settings.forceTv = forceTv.isChecked
                val port = portInput.text.toString().toIntOrNull()
                if (port != null && port in 1024..65535) settings.port = port
                Toast.makeText(activity, "设置已保存", Toast.LENGTH_SHORT).show()
                Thread {
                    try {
                        CastRuntime.restart(activity)
                    } catch (_: Exception) {
                    }
                    activity.runOnUiThread { onSaved() }
                }.start()
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun checkBox(activity: Activity, text: String, checked: Boolean, scale: Float): CheckBox =
        CheckBox(activity).apply {
            this.text = text
            isChecked = checked
            setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 14f * scale)
            setTextColor(android.graphics.Color.parseColor("#DDE5F0"))
            gravity = Gravity.CENTER_VERTICAL
            isFocusable = true
            setPadding(0, Ui.dp(activity, 4f), 0, Ui.dp(activity, 4f))
        }
}
