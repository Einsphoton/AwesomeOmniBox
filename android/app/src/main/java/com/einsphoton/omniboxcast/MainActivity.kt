package com.einsphoton.omniboxcast

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.text.TextUtils
import android.util.Patterns
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.einsphoton.omniboxcast.app.CastRuntime
import com.einsphoton.omniboxcast.app.CastService
import com.einsphoton.omniboxcast.app.NetInfo
import com.einsphoton.omniboxcast.app.ServerFinder
import com.einsphoton.omniboxcast.app.SettingsDialog
import com.einsphoton.omniboxcast.app.Ui

/**
 * 首页：投屏服务状态、OmniBox 地址、自动发现服务器、最近使用。
 * 手机和电视共用一个布局，TV 下整体放大并支持方向键焦点。
 */
class MainActivity : Activity() {

    private val handler = Handler(Looper.getMainLooper())
    private val scale: Float get() = if (isTv) 1.4f else 1f

    private var isTv = false
    private var handledLaunchUrl = false
    private var searching = false

    private lateinit var urlInput: EditText
    private lateinit var statusDot: View
    private lateinit var statusTitle: TextView
    private lateinit var statusSub: TextView
    private lateinit var statusUrl: TextView
    private lateinit var castCard: LinearLayout
    private lateinit var castTitle: TextView
    private lateinit var castSub: TextView
    private lateinit var searchBtn: TextView
    private lateinit var openBtn: TextView
    private lateinit var settingsBtn: TextView
    private lateinit var recentBox: LinearLayout
    private lateinit var recentLabel: TextView

    private val refreshRunnable = object : Runnable {
        override fun run() {
            refreshState()
            handler.postDelayed(this, 2_000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        isTv = Ui.isTelevision(this)
        if (isTv) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            Ui.enterImmersive(this)
        }
        setContentView(buildContent())
        ensureService()
        requestNotificationPermission()
        renderRecent()
        clearInputFocus()
        handleIntent(intent, openDirectly = false)
        refreshState()

        if (isTv) {
            window.decorView.post {
                urlInput.clearFocus()
                openBtn.requestFocus()
            }
        }

        if (CastRuntime.settings.serverUrl.isBlank() && !handledLaunchUrl) {
            handler.postDelayed({ if (!isFinishing) autoDiscover(true) }, 900)
        }
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent, openDirectly = true)
    }

    override fun onResume() {
        super.onResume()
        if (isTv) {
            window.decorView.post {
                urlInput.clearFocus()
                openBtn.requestFocus()
            }
        }
        refreshState()
        handler.postDelayed(refreshRunnable, 2_000)
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(refreshRunnable)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && isTv) Ui.enterImmersive(this)
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    // ------------------------------------------------------------------ 界面

    private fun buildContent(): View {
        val horizontal = Ui.dp(this, if (isTv) 72f else 20f)
        val vertical = Ui.dp(this, if (isTv) 44f else 22f)
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            isVerticalScrollBarEnabled = false
            setBackgroundResource(R.drawable.bg_app)
            clipToPadding = false
        }
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(horizontal, vertical, horizontal, Ui.dp(this@MainActivity, 40f))
        }
        scroll.addView(
            column,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT),
        )

        column.addView(buildHeader())
        column.addView(buildStatusCard(), topMargin(Ui.dp(this, 22f)))
        column.addView(buildCastCard(), topMargin(Ui.dp(this, 14f)))
        column.addView(buildServerCard(), topMargin(Ui.dp(this, 18f)))
        column.addView(buildHelpCard(), topMargin(Ui.dp(this, 18f)))
        column.addView(
            Ui.label(
                this,
                "v${BuildConfig.VERSION_NAME} · Android 7.0+ / Android TV · 内置投屏引擎，不依赖 Docker 投屏服务",
                11f * scale,
                "#5E6879",
            ),
            topMargin(Ui.dp(this, 20f)),
        )
        return scroll
    }

    private fun buildHeader(): View {
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val iconSize = Ui.dp(this, if (isTv) 72f else 54f)
        val icon = ImageView(this).apply {
            setImageResource(R.mipmap.ic_launcher)
            layoutParams = LinearLayout.LayoutParams(iconSize, iconSize)
        }
        val titles = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(Ui.dp(this@MainActivity, 14f), 0, 0, 0)
        }
        titles.addView(Ui.label(this, "OmniBox 投屏", 24f * scale, "#F3F6FB", true))
        titles.addView(Ui.label(this, "内置 DLNA · 手机 / 电视遥控器通用", 12.5f * scale, "#7D8799"), topMargin(Ui.dp(this, 4f)))

        header.addView(icon)
        header.addView(
            titles,
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
        )
        settingsBtn = Ui.button(this, "设置", false, scale * 0.92f) { openSettings() }
        header.addView(
            settingsBtn,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT),
        )
        return header
    }

    private fun buildStatusCard(): View {
        val card = Ui.card(this, scale)
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        statusDot = View(this).apply {
            background = getDrawable(R.drawable.bg_dot_good)
            layoutParams = LinearLayout.LayoutParams(Ui.dp(this@MainActivity, 9f), Ui.dp(this@MainActivity, 9f))
        }
        statusTitle = Ui.label(this, "投屏服务运行中", 15f * scale, "#F3F6FB", true).apply {
            setPadding(Ui.dp(this@MainActivity, 10f), 0, 0, 0)
        }
        row.addView(statusDot)
        row.addView(statusTitle)
        card.addView(row)

        statusSub = Ui.label(this, "同一 Wi-Fi 下的电视可直接访问投屏服务", 12.5f * scale, "#8D96A8")
        card.addView(statusSub, topMargin(Ui.dp(this, 8f)))

        statusUrl = Ui.label(this, "", 13f * scale, "#52C7FF", true)
        statusUrl.setOnClickListener { copyServiceUrl() }
        card.addView(statusUrl, topMargin(Ui.dp(this, 7f)))
        return card
    }

    private fun buildCastCard(): View {
        castCard = Ui.card(this, scale, active = true).apply { visibility = View.GONE }
        castTitle = Ui.label(this, "", 16f * scale, "#F3F6FB", true)
        castSub = Ui.label(this, "", 12.5f * scale, "#8D96A8")
        castCard.addView(castTitle)
        castCard.addView(castSub, topMargin(Ui.dp(this, 6f)))
        castCard.addView(
            Ui.button(this, "停止投屏", false, scale * 0.95f) { stopCasting() },
            topMargin(Ui.dp(this, 14f)).also { it.width = ViewGroup.LayoutParams.WRAP_CONTENT },
        )
        return castCard
    }

    private fun buildServerCard(): View {
        val card = Ui.card(this, scale)
        card.addView(Ui.section(this, "OMNIBOX 服务器", scale))

        urlInput = EditText(this).apply {
            setText(CastRuntime.settings.serverUrl)
            hint = "http://192.168.1.10:7023"
            setSingleLine()
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f * scale)
            setTextColor(Color.parseColor("#F3F6FB"))
            setHintTextColor(Color.parseColor("#4E5869"))
            background = getDrawable(R.drawable.bg_input)
            setPadding(Ui.dp(this@MainActivity, 14f), Ui.dp(this@MainActivity, 12f), Ui.dp(this@MainActivity, 14f), Ui.dp(this@MainActivity, 12f))
            isFocusableInTouchMode = true
            imeOptions = EditorInfo.IME_ACTION_GO
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_GO) {
                    openServer()
                    true
                } else {
                    false
                }
            }
        }
        card.addView(urlInput)

        val actions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        openBtn = Ui.button(this, "打开 OmniBox", true, scale) { openServer() }
        openBtn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        searchBtn = Ui.button(this, "自动搜索", false, scale) { autoDiscover(false) }
        searchBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            leftMargin = Ui.dp(this@MainActivity, 10f)
        }
        actions.addView(openBtn)
        actions.addView(searchBtn)
        card.addView(actions, topMargin(Ui.dp(this, 12f)))

        if (isTv) {
            // 电视遥控器：EditText 里按上下键要能离开输入框，否则永远够不到「打开」按钮
            urlInput.setOnKeyListener { _, keyCode, event ->
                if (event.action == android.view.KeyEvent.ACTION_DOWN) {
                    when (keyCode) {
                        android.view.KeyEvent.KEYCODE_DPAD_DOWN -> {
                            openBtn.requestFocus()
                            true
                        }

                        android.view.KeyEvent.KEYCODE_DPAD_UP -> {
                            settingsBtn.requestFocus()
                            true
                        }

                        else -> false
                    }
                } else {
                    false
                }
            }
        }

        card.addView(
            Ui.note(this, "OmniBox 默认是 7023 端口。电视上可以用「自动搜索」避免输入 IP。", scale),
            topMargin(Ui.dp(this, 10f)),
        )

        recentLabel = Ui.section(this, "最近使用", scale)
        recentLabel.setPadding(0, Ui.dp(this, 16f), 0, Ui.dp(this, 6f))
        card.addView(recentLabel)
        recentBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        card.addView(recentBox)
        return card
    }

    private fun buildHelpCard(): View {
        val card = Ui.card(this, scale)
        card.addView(Ui.section(this, "怎么用", scale))
        card.addView(
            Ui.label(
                this,
                "1. 打开 OmniBox，开始播放影片\n" +
                    "2. 点播放器右上角「投屏」，选择电视\n" +
                    "3. 电视开播后，手机会自动暂停本机播放\n\n" +
                    "电视端：方向键移动指针，OK 键点击；MENU 键可打开菜单。\n" +
                    "投屏链路：默认让电视直连源站，直连失败会自动改用本机中转。",
                13f * scale,
                "#A9B3C4",
            ).apply { setLineSpacing(Ui.dp(this@MainActivity, 5f).toFloat(), 1f) },
        )
        return card
    }

    private fun topMargin(value: Int): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = value
        }

    // ------------------------------------------------------------------ 状态

    private fun ensureService() {
        try {
            CastRuntime.ensureStarted(this)
        } catch (_: Exception) {
        }
        val intent = Intent(this, CastService::class.java)
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
        } catch (e: Exception) {
            toast("投屏服务启动失败：${e.message}")
        }
    }

    private fun refreshState() {
        val engine = CastRuntime.engine
        val running = engine?.running == true
        val error = CastRuntime.lastError

        statusDot.background = getDrawable(if (running) R.drawable.bg_dot_good else R.drawable.bg_dot_warn)
        statusTitle.text = when {
            running -> "投屏服务运行中"
            error != null -> "投屏服务未启动"
            else -> "正在启动投屏服务…"
        }
        statusSub.text = when {
            running -> "同一 Wi-Fi 下的电视可直接访问；切到后台也会保持运行"
            error != null -> error
            else -> "正在绑定端口…"
        }
        statusUrl.text = CastRuntime.serviceUrl(this).let { "$it  ·  点此复制" }

        val session = engine?.currentSession
        if (session != null) {
            castCard.visibility = View.VISIBLE
            castTitle.text = "正在投屏到「${session.deviceName}」"
            castSub.text = "${session.modeLabel} · ${session.title}"
        } else {
            castCard.visibility = View.GONE
        }
    }

    private fun renderRecent() {
        if (!::recentBox.isInitialized) return
        recentBox.removeAllViews()
        val recent = CastRuntime.settings.recentServers
        recentLabel.visibility = if (recent.isEmpty()) View.GONE else View.VISIBLE
        for (url in recent) {
            val row = TextView(this).apply {
                text = url
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f * scale)
                setTextColor(Color.parseColor("#CFE0F2"))
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                background = getDrawable(R.drawable.bg_row)
                setPadding(Ui.dp(this@MainActivity, 14f), Ui.dp(this@MainActivity, 12f), Ui.dp(this@MainActivity, 14f), Ui.dp(this@MainActivity, 12f))
                isClickable = true
                isFocusable = true
                setOnClickListener {
                    urlInput.setText(url)
                    openServer()
                }
            }
            recentBox.addView(row, topMargin(Ui.dp(this, 6f)))
        }
    }

    // ------------------------------------------------------------------ 操作

    private fun clearInputFocus() {
        try {
            urlInput.clearFocus()
            val manager = getSystemService(Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
            manager.hideSoftInputFromWindow(urlInput.windowToken, 0)
        } catch (_: Exception) {
        }
    }

    private fun openServer() {
        var raw = urlInput.text.toString().trim()
        if (raw.isEmpty()) {
            toast("请先填写 OmniBox 地址")
            urlInput.requestFocus()
            return
        }
        if (!raw.startsWith("http://", true) && !raw.startsWith("https://", true)) raw = "http://$raw"
        raw = raw.trimEnd('/')
        if (!Patterns.WEB_URL.matcher(raw).matches()) {
            toast("地址格式不对，例如 http://192.168.1.10:7023")
            return
        }
        try {
            CastRuntime.ensureStarted(this)
        } catch (_: Exception) {
        }
        clearInputFocus()
        CastRuntime.settings.serverUrl = raw
        CastRuntime.settings.addRecent(raw)
        urlInput.setText(raw)
        renderRecent()
        startActivity(Intent(this, WebActivity::class.java).putExtra(WebActivity.EXTRA_URL, raw))
    }

    private fun autoDiscover(silent: Boolean) {
        if (searching) return
        val prefix = NetInfo.prefix()
        if (prefix == null) {
            if (!silent) toast("没有连上局域网 Wi-Fi / 网线")
            return
        }
        searching = true
        searchBtn.isEnabled = false
        searchBtn.text = "搜索中…"
        if (!silent) toast("正在搜索局域网内的 OmniBox（7023 端口）…")
        ServerFinder.find(prefix) { list ->
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                searching = false
                searchBtn.isEnabled = true
                searchBtn.text = "自动搜索"
                when {
                    list.isEmpty() -> if (!silent) toast("没搜到 OmniBox，请手动填写地址")
                    list.size == 1 -> {
                        urlInput.setText(list[0])
                        openServer()
                    }

                    else -> showServerList(list)
                }
            }
        }
    }

    private fun showServerList(servers: List<String>) {
        AlertDialog.Builder(this, R.style.Theme_OmniBoxCast_Dialog)
            .setTitle("选择 OmniBox 服务器")
            .setItems(servers.toTypedArray()) { _, index ->
                urlInput.setText(servers[index])
                openServer()
            }
            .setNegativeButton("手动输入", null)
            .show()
    }

    private fun stopCasting() {
        toast("正在停止投屏…")
        Thread {
            try {
                CastRuntime.engine?.stopCasting()
            } catch (_: Exception) {
            }
            runOnUiThread { refreshState() }
        }.start()
    }

    private fun openSettings() {
        SettingsDialog.show(this) { refreshState() }
    }

    private fun copyServiceUrl() {
        val manager = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        manager.setPrimaryClip(ClipData.newPlainText("OmniBox 投屏地址", CastRuntime.serviceUrl(this)))
        toast("投屏服务地址已复制")
    }

    private fun handleIntent(intent: Intent?, openDirectly: Boolean) {
        if (intent == null) return
        val shared = when (intent.action) {
            Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT)
            else -> null
        }
        if (!shared.isNullOrBlank()) {
            val match = Regex("https?://\\S+").find(shared)
            if (match != null && ::urlInput.isInitialized) {
                urlInput.setText(match.value)
                handledLaunchUrl = true
                if (openDirectly) openServer() else toast("已填入分享的链接")
            }
        }

        val data = intent.data
        if (data != null && data.scheme == "omniboxcast") {
            val url = data.getQueryParameter("url")
            if (!url.isNullOrBlank() && ::urlInput.isInitialized) {
                urlInput.setText(url)
                handledLaunchUrl = true
                openServer()
            }
        }

        val extra = intent.getStringExtra(EXTRA_URL)
        if (!extra.isNullOrBlank() && ::urlInput.isInitialized) {
            urlInput.setText(extra)
            handledLaunchUrl = true
            openServer()
        }
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        try {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1001)
        } catch (_: Exception) {
        }
    }

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }

    companion object {
        const val EXTRA_URL = "com.einsphoton.omniboxcast.EXTRA_URL"
    }
}
