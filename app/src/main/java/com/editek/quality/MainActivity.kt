package com.editek.quality

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.IntentFilter
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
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
    private val releaseApiUrl = "https://api.github.com/repos/pakilino/QUALITY/releases/latest"
    private val updateExecutor = Executors.newSingleThreadExecutor()
    private var activeDownloadId = -1L
    private var pendingApkFile: File? = null
    private var waitingForInstallPermission = false
    private var receiverRegistered = false
    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L) == activeDownloadId) {
                handleUpdateDownloadComplete()
            }
        }
    }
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
            text = "Version ${BuildConfig.VERSION_NAME}  •  Developed by EDITEK SOLUTIONS"
            textSize = 11f
            setTextColor(Color.rgb(95, 105, 120))
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(9), dp(8), dp(9))
            setBackgroundColor(Color.WHITE)
            contentDescription = "Version ${BuildConfig.VERSION_NAME}. Developed by EDITEK SOLUTIONS"
        }
        root.addView(footer, LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContentView(root)

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.settings.apply {
            javaScriptEnabled = true
            userAgentString = "$userAgentString QualitySchool/${BuildConfig.VERSION_NAME}"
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

        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(downloadReceiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(downloadReceiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE))
        }
        receiverRegistered = true

        if (intent?.data?.scheme == "kabalequality") {
            handleGoogleSignInReturn(intent)
        } else {
            checkForUpdateThenLaunch(savedInstanceState)
        }
    }


    private data class UpdateInfo(val version: String, val apkUrl: String)

    private fun checkForUpdateThenLaunch(savedInstanceState: Bundle?) {
        updateExecutor.execute {
            var update: UpdateInfo? = null
            try {
                val connection = (URL(releaseApiUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 5000
                    readTimeout = 5000
                    setRequestProperty("Accept", "application/vnd.github+json")
                    setRequestProperty("User-Agent", "QualitySchool-Android")
                }
                try {
                    if (connection.responseCode == HttpURLConnection.HTTP_OK) {
                        val json = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
                        val version = json.optString("tag_name", "").removePrefix("v")
                        val assets = json.optJSONArray("assets")
                        var apkUrl = ""
                        if (assets != null) {
                            for (i in 0 until assets.length()) {
                                val asset = assets.optJSONObject(i) ?: continue
                                if (asset.optString("name") == "app-release.apk") {
                                    apkUrl = asset.optString("browser_download_url", "")
                                    break
                                }
                            }
                        }
                        if (version.isNotBlank() && apkUrl.startsWith("https://") &&
                            compareVersions(version, BuildConfig.VERSION_NAME) > 0) {
                            update = UpdateInfo(version, apkUrl)
                        }
                    }
                } finally {
                    connection.disconnect()
                }
            } catch (_: Exception) {
                // Update checks are silent. If offline or unavailable, continue to the portal.
            }
            runOnUiThread {
                if (update != null) showMandatoryUpdate(update!!)
                else launchSchoolPortal(savedInstanceState)
            }
        }
    }

    private fun compareVersions(remote: String, local: String): Int {
        val a = remote.split(".").map { it.toIntOrNull() ?: 0 }
        val b = local.split(".").map { it.toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(a.size, b.size)) {
            val av = a.getOrElse(i) { 0 }
            val bv = b.getOrElse(i) { 0 }
            if (av != bv) return av.compareTo(bv)
        }
        return 0
    }

    private fun launchSchoolPortal(savedInstanceState: Bundle?) {
        val restored = savedInstanceState?.let { web.restoreState(it) }
        if (restored == null) web.loadUrl(homeUrl)
    }

    private fun showMandatoryUpdate(update: UpdateInfo) {
        AlertDialog.Builder(this)
            .setTitle("New update available")
            .setMessage("New update available. A new version must be installed before using the app.")
            .setPositiveButton("Download update") { _, _ -> downloadUpdate(update) }
            .setNegativeButton("Exit app") { _, _ -> finish() }
            .setCancelable(false)
            .show()
    }

    private fun downloadUpdate(update: UpdateInfo) {
        try {
            val fileName = "quality-school-${update.version}.apk"
            pendingApkFile = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), fileName)
            pendingApkFile?.delete()
            val request = DownloadManager.Request(Uri.parse(update.apkUrl))
                .setTitle("Quality School update")
                .setDescription("Downloading version ${update.version}")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false)
                .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, fileName)
            activeDownloadId = (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            AlertDialog.Builder(this)
                .setTitle("Downloading update")
                .setMessage("The update is downloading. You will be asked to install it when the download finishes.")
                .setPositiveButton("OK", null)
                .setCancelable(false)
                .show()
        } catch (_: Exception) {
            showUpdateDownloadError()
        }
    }

    private fun handleUpdateDownloadComplete() {
        val manager = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val cursor = manager.query(DownloadManager.Query().setFilterById(activeDownloadId))
        var successful = false
        cursor?.use {
            if (it.moveToFirst()) {
                successful = it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
            }
        }
        val file = pendingApkFile
        if (successful && file != null && file.exists() && file.length() > 0L) {
            AlertDialog.Builder(this)
                .setTitle("Download complete")
                .setMessage("The update has downloaded. Install the new version now?")
                .setPositiveButton("Install") { _, _ -> requestInstallPermissionOrInstall(file) }
                .setNegativeButton("Exit app") { _, _ -> finish() }
                .setCancelable(false)
                .show()
        } else {
            showUpdateDownloadError()
        }
    }

    private fun showUpdateDownloadError() {
        AlertDialog.Builder(this)
            .setTitle("Update download failed")
            .setMessage("The update could not be downloaded. Check your internet connection and try again.")
            .setPositiveButton("Try again") { _, _ -> checkForUpdateThenLaunch(null) }
            .setNegativeButton("Exit app") { _, _ -> finish() }
            .setCancelable(false)
            .show()
    }

    private fun requestInstallPermissionOrInstall(file: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            waitingForInstallPermission = true
            startActivityForResult(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")),
                REQUEST_INSTALL_PERMISSION
            )
            return
        }
        openPackageInstaller(file)
    }

    private fun openPackageInstaller(file: File) {
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(installIntent)
        } catch (_: Exception) {
            AlertDialog.Builder(this)
                .setTitle("Cannot open installer")
                .setMessage("The downloaded update is ready, but Android could not open the installer. Please try again.")
                .setPositiveButton("OK") { _, _ -> finish() }
                .setCancelable(false)
                .show()
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_INSTALL_PERMISSION && waitingForInstallPermission) {
            waitingForInstallPermission = false
            val file = pendingApkFile
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()) {
                if (file != null && file.exists()) openPackageInstaller(file)
            } else {
                AlertDialog.Builder(this)
                    .setTitle("Installation permission required")
                    .setMessage("Allow Quality School to install its downloaded update before continuing.")
                    .setPositiveButton("Open settings") { _, _ ->
                        if (file != null) requestInstallPermissionOrInstall(file)
                    }
                    .setNegativeButton("Exit app") { _, _ -> finish() }
                    .setCancelable(false)
                    .show()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (waitingForInstallPermission && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            packageManager.canRequestPackageInstalls()) {
            waitingForInstallPermission = false
            pendingApkFile?.let { if (it.exists()) openPackageInstaller(it) }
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
        if (receiverRegistered) {
            try { unregisterReceiver(downloadReceiver) } catch (_: Exception) {}
            receiverRegistered = false
        }
        updateExecutor.shutdownNow()
        if (this::web.isInitialized) {
            web.stopLoading()
            web.destroy()
        }
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object { private const val REQUEST_INSTALL_PERMISSION = 7201 }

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
