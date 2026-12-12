package com.editek.quality

import android.annotation.SuppressLint
import android.app.Activity
import android.animation.ValueAnimator
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.animation.LinearInterpolator
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var loadingOverlay: FrameLayout
    private lateinit var errorOverlay: TextView
    private val homeUrl = "https://4ebwo9yw.basicdeploy.com/"
    private val retryHandler = Handler(Looper.getMainLooper())
    private var silentRetryCount = 0
    private var retryPending = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(16, 41, 95)
        window.navigationBarColor = Color.BLACK

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
        }
        val content = FrameLayout(this)
        web = WebView(this)
        content.addView(web, FrameLayout.LayoutParams(-1, -1))

        loadingOverlay = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
            addView(ColorSpinner(this@MainActivity), FrameLayout.LayoutParams(dp(54), dp(54), Gravity.CENTER))
        }
        content.addView(loadingOverlay, FrameLayout.LayoutParams(-1, -1))

        errorOverlay = TextView(this).apply {
            text = "Connection to the server failed. Try again"
            textSize = 15f
            setTextColor(Color.rgb(45, 55, 72))
            gravity = Gravity.CENTER
            setPadding(dp(28), dp(20), dp(28), dp(20))
            setBackgroundColor(Color.WHITE)
            visibility = View.GONE
            isClickable = true
            setOnClickListener {
                visibility = View.GONE
                loadingOverlay.visibility = View.VISIBLE
                web.loadUrl(homeUrl)
            }
        }
        content.addView(errorOverlay, FrameLayout.LayoutParams(-1, -1))
        root.addView(content, LinearLayout.LayoutParams(-1, 0, 1f))

        val footer = TextView(this).apply {
            text = "Version 0.0.0  •  Developed by EDITEK SOLUTION’S"
            textSize = 11f
            setTextColor(Color.rgb(95, 105, 120))
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(9), dp(8), dp(9))
            setBackgroundColor(Color.WHITE)
            contentDescription = "Version 0.0.0. Developed by EDITEK SOLUTION’S"
        }
        root.addView(footer, LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContentView(root)

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = false
            cacheMode = WebSettings.LOAD_DEFAULT
            loadsImagesAutomatically = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            allowFileAccess = false
            allowContentAccess = false
        }

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (uri.scheme == "https" && uri.host == Uri.parse(homeUrl).host && uri.path == "/auth/google") {
                    val nativeAuthUrl = uri.buildUpon().clearQuery().appendQueryParameter("native", "1").build()
                    startActivity(Intent(Intent.ACTION_VIEW, nativeAuthUrl))
                    return true
                }
                if (uri.scheme == "https" && uri.host == Uri.parse(homeUrl).host) return false
                if (uri.scheme == "http" || uri.scheme == "https") {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                    return true
                }
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                loadingOverlay.visibility = View.VISIBLE
                errorOverlay.visibility = View.GONE
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (Uri.parse(url).host != Uri.parse(homeUrl).host) return
                view.evaluateJavascript("(document.body && document.body.innerText ? document.body.innerText : '').toLowerCase()") { result ->
                    val pageText = result.orEmpty()
                    val isWakePage = listOf("waking up", "container is starting", "starting your container", "container is waking", "please wait while").any { pageText.contains(it) }
                    if (isWakePage) {
                        scheduleSilentRetry()
                    } else {
                        retryHandler.removeCallbacksAndMessages(null)
                        retryPending = false
                        silentRetryCount = 0
                        loadingOverlay.visibility = View.GONE
                    }
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) scheduleSilentRetry()
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: android.webkit.WebResourceResponse) {
                if (request.isForMainFrame && errorResponse.statusCode >= 500) scheduleSilentRetry()
                else if (request.isForMainFrame && errorResponse.statusCode >= 400) showConnectionError()
            }
        }

        handleGoogleSignInReturn(intent)
        if (intent?.data?.scheme != "kabalequality" && savedInstanceState == null) web.loadUrl(homeUrl)
        else if (intent?.data?.scheme != "kabalequality") {
            val restored = savedInstanceState?.let { web.restoreState(it) }
            if (restored == null) web.loadUrl(homeUrl)
        }
    }

    private fun scheduleSilentRetry() {
        loadingOverlay.visibility = View.VISIBLE
        errorOverlay.visibility = View.GONE
        if (retryPending) return
        if (silentRetryCount >= 30) {
            showConnectionError()
            return
        }
        silentRetryCount++
        retryPending = true
        retryHandler.postDelayed({
            retryPending = false
            web.loadUrl(homeUrl)
        }, 2000L)
    }

    private fun showConnectionError() {
        loadingOverlay.visibility = View.GONE
        errorOverlay.visibility = View.VISIBLE
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleGoogleSignInReturn(intent)
    }

    private fun handleGoogleSignInReturn(intent: Intent?) {
        val uri = intent?.data ?: return
        if (uri.scheme != "kabalequality" || uri.host != "auth") return
        val ticket = uri.getQueryParameter("ticket") ?: return
        if (!ticket.matches(Regex("[A-Za-z0-9_-]{40,60}"))) return
        loadingOverlay.visibility = View.VISIBLE
        errorOverlay.visibility = View.GONE
        web.loadUrl(homeUrl + "auth/google/complete?ticket=" + Uri.encode(ticket))
    }

    override fun onSaveInstanceState(outState: Bundle) {
        web.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (this::web.isInitialized && web.canGoBack()) web.goBack()
        else super.onBackPressed()
    }

    override fun onDestroy() {
        if (this::web.isInitialized) {
            web.stopLoading()
            web.destroy()
        }
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private class ColorSpinner(context: android.content.Context) : View(context) {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = dp(5).toFloat()
            strokeCap = Paint.Cap.ROUND
        }
        private val bounds = RectF()
        private var rotation = 0f
        private var hue = 0f
        private val animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 300L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                val value = it.animatedValue as Float
                rotation = value * 360f
                hue = value * 360f
                invalidate()
            }
        }

        override fun onAttachedToWindow() {
            super.onAttachedToWindow()
            animator.start()
        }

        override fun onDetachedFromWindow() {
            animator.cancel()
            super.onDetachedFromWindow()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val inset = paint.strokeWidth / 2f + dp(2)
            bounds.set(inset, inset, width - inset, height - inset)
            paint.color = Color.HSVToColor(floatArrayOf(hue, 0.82f, 0.88f))
            canvas.drawArc(bounds, rotation, 285f, false, paint)
        }

        private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
    }
}
