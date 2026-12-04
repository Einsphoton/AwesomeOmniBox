package com.einsphoton.omniboxcast

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import com.einsphoton.omniboxcast.app.CastRuntime
import com.einsphoton.omniboxcast.app.SettingsDialog
import com.einsphoton.omniboxcast.app.Ui
import com.einsphoton.omniboxcast.app.WebAssets
import org.json.JSONObject

/**
 * OmniBox 网页容器：加载播放页，注入 cast.js（以及电视遥控器指针脚本）。
 * 投屏引擎跑在本机，网页里的「投屏」按钮通过 127.0.0.1/LAN IP 的 7024 端口访问它。
 */
class WebActivity : Activity() {

    private lateinit var root: FrameLayout
    private lateinit var webView: WebView
    private lateinit var progress: ProgressBar
    private lateinit var errorView: TextView

    private var tv = false
    private var hintShown = false
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private lateinit var chromeClient: WebChromeClient
    private var pageUrl = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tv = Ui.isTelevision(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (tv) Ui.enterImmersive(this)

        pageUrl = intent.getStringExtra(EXTRA_URL)?.trim().orEmpty()
        if (pageUrl.isBlank()) pageUrl = CastRuntime.settings.serverUrl
        if (pageUrl.isBlank() || !pageUrl.startsWith("http")) {
            Toast.makeText(this, "没有有效的 OmniBox 地址", Toast.LENGTH_SHORT).show()
            finish()
            return
        }

        try {
            CastRuntime.ensureStarted(this)
        } catch (_: Exception) {
        }

        buildUi()
        configureWebView()
        webView.loadUrl(pageUrl)
    }

    private fun buildUi() {
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }

        webView = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            isFocusable = true
            isFocusableInTouchMode = true
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        root.addView(
            webView,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )

        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = false
            max = 100
            progress = 0
            progressTintList = ColorStateList.valueOf(Color.parseColor("#52C7FF"))
            visibility = View.GONE
        }
        root.addView(
            progress,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 3f), Gravity.TOP),
        )

        errorView = TextView(this).apply {
            setBackgroundColor(Color.parseColor("#E60B0D12"))
            setTextColor(Color.parseColor("#DDE5F0"))
            textSize = 16f
            gravity = Gravity.CENTER
            text = "打不开这个页面\n\n请检查 OmniBox 地址和网络\n点按屏幕重试"
            visibility = View.GONE
            isClickable = true
            setOnClickListener {
                errorView.visibility = View.GONE
                webView.visibility = View.VISIBLE
                webView.reload()
            }
        }
        root.addView(
            errorView,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )

        setContentView(root)
    }

    private fun configureWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        settings.loadsImagesAutomatically = true
        settings.loadWithOverviewMode = true
        settings.useWideViewPort = true
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.setSupportMultipleWindows(false)
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.userAgentString = settings.userAgentString + " OmniBoxCast/" + BuildConfig.VERSION_NAME

        try {
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
        } catch (_: Exception) {
        }

        if (BuildConfig.DEBUG) {
            try {
                WebView.setWebContentsDebuggingEnabled(true)
            } catch (_: Exception) {
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url?.toString().orEmpty()
                if (url.startsWith("http://") || url.startsWith("https://")) return false
                openExternal(url)
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                progress.visibility = View.VISIBLE
                progress.progress = 0
                errorView.visibility = View.GONE
            }

            override fun onPageFinished(view: WebView, url: String?) {
                progress.visibility = View.GONE
                if (!url.isNullOrBlank() && url.startsWith("http")) inject(url)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (request.isForMainFrame) showError(error.description?.toString())
            }

            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: android.net.http.SslError) {
                // 局域网 OmniBox 通常是 http；自签证书不自动放行，避免被劫持
                handler.cancel()
                showError("SSL 证书校验失败")
            }
        }

        chromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                if (newProgress >= 100) progress.visibility = View.GONE
            }

            override fun onShowCustomView(view: View, callback: WebChromeClient.CustomViewCallback) {
                if (customView != null) {
                    callback.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
                webView.visibility = View.GONE
                root.addView(
                    view,
                    FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
                )
                if (tv) Ui.enterImmersive(this@WebActivity)
            }

            override fun onHideCustomView() {
                val view = customView ?: return
                customView = null
                try {
                    root.removeView(view)
                } catch (_: Exception) {
                }
                customViewCallback?.onCustomViewHidden()
                customViewCallback = null
                webView.visibility = View.VISIBLE
                webView.requestFocus()
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                request.deny()
            }

            override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                Log.d(
                    "OmniBoxWeb",
                    "${consoleMessage.message()} @${consoleMessage.sourceId()}:${consoleMessage.lineNumber()}",
                )
                return true
            }
        }

        webView.webChromeClient = chromeClient
        webView.addJavascriptInterface(NativeBridge(), "OmniBoxNative")

        if (!tv) {
            webView.setOnLongClickListener {
                showMenu()
                true
            }
        }
    }

    /** 电视遥控器点中输入框时，JS 调这里唤起系统输入法 */
    inner class NativeBridge {
        @android.webkit.JavascriptInterface
        fun openKeyboard() {
            runOnUiThread {
                try {
                    webView.requestFocus()
                    val manager = getSystemService(INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
                    manager.showSoftInput(webView, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
                } catch (_: Exception) {
                }
            }
        }

        @android.webkit.JavascriptInterface
        fun toast(message: String) {
            runOnUiThread {
                Toast.makeText(this@WebActivity, message, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun inject(url: String) {
        val engine = CastRuntime.engine ?: return
        val base = CastRuntime.lanBase(this) ?: "http://127.0.0.1:${engine.port}"
        val castJs = WebAssets.readText(this, "web/cast.js") ?: return
        val builder = StringBuilder()
        builder.append("window.OMNIBOX_CAST={base:")
            .append(JSONObject.quote(base))
            .append(",port:")
            .append(engine.port)
            .append(",version:")
            .append(JSONObject.quote(BuildConfig.VERSION_NAME))
            .append("};\n")
        builder.append(castJs).append('\n')

        if (tv && CastRuntime.settings.tvCursor) {
            WebAssets.readText(this, "web/tv-nav.js")?.let { builder.append(it).append('\n') }
        }
        if (tv) {
            builder.append("try{document.documentElement.setAttribute('data-obx-tv','1')}catch(e){}")
        }

        webView.evaluateJavascript(builder.toString(), null)
        webView.evaluateJavascript(
            "(function(){try{return window.omniboxCast ? 'cast-' + window.omniboxCast.version : 'cast-missing';}catch(e){return 'cast-error';}})()",
        ) { result ->
            Log.d("OmniBoxWeb", "投屏层探测: $result")
        }
        if (tv) webView.requestFocus()

        if (tv && !hintShown) {
            hintShown = true
            Toast.makeText(
                this,
                "遥控器：方向键移动指针，OK 键点击；MENU 键打开菜单",
                Toast.LENGTH_LONG,
            ).show()
        }
        Log.d("OmniBoxWeb", "已注入投屏层 base=$base url=$url")
    }

    private fun showError(message: String?) {
        progress.visibility = View.GONE
        errorView.text = "打不开这个页面\n\n${message ?: "网络或服务器不可达"}\n\n地址：$pageUrl\n点按屏幕重试"
        errorView.visibility = View.VISIBLE
        webView.visibility = View.GONE
    }

    private fun openExternal(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
            Toast.makeText(this, "无法打开链接", Toast.LENGTH_SHORT).show()
        }
    }

    private fun showMenu() {
        val items = arrayOf("打开投屏面板", "重新加载", "返回首页", "切换服务器", "投屏设置", "退出")
        AlertDialog.Builder(this, R.style.Theme_OmniBoxCast_Dialog)
            .setTitle("OmniBox 投屏")
            .setItems(items) { _, index ->
                when (index) {
                    0 -> openCastPanel()
                    1 -> webView.reload()
                    2 -> goHome()
                    3 -> goHome()
                    4 -> SettingsDialog.show(this) {
                        webView.reload()
                    }

                    5 -> finishAffinity()
                }
            }
            .setNegativeButton("关闭", null)
            .show()
    }

    private fun openCastPanel() {
        webView.evaluateJavascript(
            "(function(){try{if(window.omniboxCast){window.omniboxCast.open();return '1';}}catch(e){}return '0';})()",
        ) { result ->
            if (result == null || result.contains("0")) {
                Toast.makeText(this, "页面里还没有播放器，先播放一个视频", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun goHome() {
        startActivity(
            Intent(this, MainActivity::class.java).addFlags(
                Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP,
            ),
        )
        finish()
    }

    override fun onBackPressed() {
        if (customView != null) {
            chromeClient.onHideCustomView()
            return
        }
        webView.evaluateJavascript(
            "(function(){try{var s=window.omniboxCast;if(s&&s.state&&s.state.open){s.close();return '1';}}catch(e){}return '0';})()",
        ) { result ->
            if (result != null && result.contains("1")) return@evaluateJavascript
            if (webView.canGoBack()) webView.goBack() else finish()
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS) {
            showMenu()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && tv) {
            Ui.enterImmersive(this)
            webView.requestFocus()
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.resumeTimers()
        if (tv) webView.requestFocus()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        if (customView != null) {
            try {
                root.removeView(customView)
            } catch (_: Exception) {
            }
            customView = null
        }
        try {
            webView.loadUrl("about:blank")
            webView.stopLoading()
            webView.destroy()
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    companion object {
        const val EXTRA_URL = "com.einsphoton.omniboxcast.EXTRA_URL"
    }
}
