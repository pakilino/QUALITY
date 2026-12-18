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
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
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
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewConfiguration
import android.view.animation.LinearInterpolator
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.Button
import android.widget.TextView

class MainActivity : Activity() {
    private lateinit var web: WebView
    @Volatile private var navigationMenuOpen = false
    private lateinit var pullRefreshLayout: PullToRefreshLayout
    private var pullToRefreshInProgress = false
    private lateinit var loadingOverlay: FrameLayout
    private lateinit var errorOverlay: LinearLayout
    private val homeUrl = "https://4ebwo9yw.basicdeploy.com/"
    private val releaseApiUrl = "https://github.com/pakilino/QUALITY/releases/latest/download/app-version.json"
    private val updateExecutor = Executors.newSingleThreadExecutor()
    private var activeDownloadId = -1L
    private var pendingApkFile: File? = null
    private var waitingForInstallPermission = false
    private var updateProgressDialog: AlertDialog? = null
    private var updateProgressBar: ProgressBar? = null
    private var updateProgressLabel: TextView? = null
    private var updateActionButton: Button? = null
    private var updateTarget: UpdateInfo? = null
    private val progressHandler = Handler(Looper.getMainLooper())
    private val progressTask = object : Runnable { override fun run() { updateDownloadProgress(); if (activeDownloadId != -1L) progressHandler.postDelayed(this, 400L) } }
    private var receiverRegistered = false
    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L) == activeDownloadId) {
                handleUpdateDownloadComplete()
            }
        }
    }
    private val retryHandler = Handler(Looper.getMainLooper())
    private val updateCheckHandler = Handler(Looper.getMainLooper())
    private var activityResumed = false
    private var startupUpdateCheckPending = true
    private var updateCheckInProgress = false
    private var updateDialogShown = false
    private val updateCheckIntervalMs = 5 * 60 * 1000L
    private val periodicUpdateCheck = object : Runnable {
        override fun run() {
            if (!activityResumed || updateDialogShown) return
            if (updateCheckInProgress) {
                scheduleNextUpdateCheck()
                return
            }
            checkForUpdateInBackground()
        }
    }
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
        pullRefreshLayout = PullToRefreshLayout(this, { refreshCurrentPage() }, { web.scrollY > 0 || navigationMenuOpen })
        val content = pullRefreshLayout
        web = WebView(this)
        web.addJavascriptInterface(NavigationMenuBridge(), "KqpsNativeMenu")
        content.addView(web, FrameLayout.LayoutParams(-1, -1))

        loadingOverlay = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
            addView(ColorSpinner(this@MainActivity), FrameLayout.LayoutParams(dp(54), dp(54), Gravity.CENTER))
        }
        content.addView(loadingOverlay, FrameLayout.LayoutParams(-1, -1))

        errorOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(28), dp(24), dp(28), dp(24))
            setBackgroundColor(Color.WHITE)
            visibility = View.GONE

            addView(TextView(this@MainActivity).apply {
                text = "Connection to the server failed. Try again"
                textSize = 16f
                setTextColor(Color.rgb(45, 55, 72))
                gravity = Gravity.CENTER
            }, LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT))

            addView(Button(this@MainActivity).apply {
                text = "Try again"
                isAllCaps = false
                textSize = 15f
                setTextColor(Color.WHITE)
                setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(33, 75, 208)))
                setPadding(dp(28), dp(8), dp(28), dp(8))
                setOnClickListener {
                    retryHandler.removeCallbacksAndMessages(null)
                    retryPending = false
                    silentRetryCount = 0
                    errorOverlay.visibility = View.GONE
                    loadingOverlay.visibility = View.VISIBLE
                    web.loadUrl(homeUrl, mapOf("Cache-Control" to "no-cache"))
                }
            }, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(18) })
        }
        content.addView(errorOverlay, FrameLayout.LayoutParams(-1, -1))
        root.addView(content, LinearLayout.LayoutParams(-1, 0, 1f))

        val footer = TextView(this).apply {
            text = "Version: ${BuildConfig.VERSION_NAME}  •  Developed by EDITEK SOLUTIONS"
            textSize = 11f
            setTextColor(Color.rgb(95, 105, 120))
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(9), dp(8), dp(9))
            setBackgroundColor(Color.WHITE)
            contentDescription = "Version: ${BuildConfig.VERSION_NAME}. Developed by EDITEK SOLUTIONS"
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
            cacheMode = WebSettings.LOAD_NO_CACHE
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
                if (!pullToRefreshInProgress) loadingOverlay.visibility = View.VISIBLE
                errorOverlay.visibility = View.GONE
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (Uri.parse(url).host != Uri.parse(homeUrl).host) return
                // The first document is fetched without cache so menu/navigation fixes are current.
                // Restore normal caching after the fresh page and its resources have loaded.
                view.settings.cacheMode = WebSettings.LOAD_DEFAULT
                hideBasicDeployNotice(view)
                enableAndroidMenuScrolling(view)
                view.evaluateJavascript("(document.body && document.body.innerText ? document.body.innerText : '').toLowerCase()") { result ->
                    val pageText = result.orEmpty()
                    val isWakePage = listOf("waking up", "container is starting", "starting your container", "container is waking", "please wait while").any { pageText.contains(it) }
                    finishPullRefresh()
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
                if (request.isForMainFrame) {
                    retryHandler.removeCallbacksAndMessages(null)
                    retryPending = false
                    silentRetryCount = 0
                    view.stopLoading()
                    finishPullRefresh()
                    showConnectionError()
                }
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: android.webkit.WebResourceResponse) {
                if (request.isForMainFrame && errorResponse.statusCode >= 500) { finishPullRefresh(); scheduleSilentRetry() }
                else if (request.isForMainFrame && errorResponse.statusCode >= 400) { finishPullRefresh(); showConnectionError() }
            }
        }

        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(downloadReceiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), Context.RECEIVER_EXPORTED)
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


    private data class UpdateInfo(val version: String, val apkUrl: String, val apkSha256: String)

    private fun checkForUpdateThenLaunch(savedInstanceState: Bundle?) {
        startupUpdateCheckPending = true
        fetchLatestUpdate { update ->
            startupUpdateCheckPending = false
            if (update != null) showMandatoryUpdate(update)
            else launchSchoolPortal(savedInstanceState)
        }
    }

    // Poll only while the Activity is visible. No service, alarm, or wake lock is used.
    private fun checkForUpdateInBackground() {
        if (!activityResumed || updateCheckInProgress || updateDialogShown) return
        fetchLatestUpdate { update ->
            if (update != null && activityResumed && !isFinishing) {
                showMandatoryUpdate(update)
            } else if (activityResumed) {
                scheduleNextUpdateCheck()
            }
        }
    }

    private fun scheduleNextUpdateCheck() {
        updateCheckHandler.removeCallbacks(periodicUpdateCheck)
        if (activityResumed && !updateDialogShown) {
            updateCheckHandler.postDelayed(periodicUpdateCheck, updateCheckIntervalMs)
        }
    }

    private fun fetchLatestUpdate(onComplete: (UpdateInfo?) -> Unit) {
        if (updateCheckInProgress) return
        updateCheckInProgress = true
        updateExecutor.execute {
            var update: UpdateInfo? = null
            try {
                // A cache-buster and no-cache headers ensure the latest tiny manifest is read.
                val checkUrl = releaseApiUrl + "?check=" + System.currentTimeMillis()
                val connection = (URL(checkUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 4000
                    readTimeout = 4000
                    useCaches = false
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Cache-Control", "no-cache, no-store")
                    setRequestProperty("Pragma", "no-cache")
                    setRequestProperty("User-Agent", "QualitySchool-Android")
                }
                try {
                    if (connection.responseCode == HttpURLConnection.HTTP_OK) {
                        val json = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
                        val version = json.optString("version", "")
                        val apkUrl = json.optString("apkUrl", "")
                        val apkSha256 = json.optString("apkSha256", "").trim().lowercase()
                        if (version.matches(Regex("^\\d+\\.\\d+\\.\\d+$")) &&
                            isTrustedApkUrl(apkUrl) &&
                            apkSha256.matches(Regex("^[a-f0-9]{64}$")) &&
                            compareVersions(version, BuildConfig.VERSION_NAME) > 0) {
                            update = UpdateInfo(version, apkUrl, apkSha256)
                        }
                    }
                } finally {
                    connection.disconnect()
                }
            } catch (_: Exception) {
                // Silent and lightweight: a failed check never interrupts portal use.
            }
            runOnUiThread {
                updateCheckInProgress = false
                onComplete(update)
            }
        }
    }

    private fun isTrustedApkUrl(raw: String): Boolean {
        return try {
            val uri = Uri.parse(raw)
            uri.scheme == "https" &&
                uri.host == "github.com" &&
                uri.userInfo == null &&
                uri.port == -1 &&
                (uri.path ?: "").startsWith("/pakilino/QUALITY/releases/download/") &&
                uri.query.isNullOrEmpty() &&
                uri.fragment.isNullOrEmpty()
        } catch (_: Exception) {
            false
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
        // Do not restore an older cached WebView document: it can retain stale menu JavaScript.
        // Clear only WebView's resource cache; cookies/session remain intact.
        web.stopLoading()
        web.clearCache(true)
        web.settings.cacheMode = WebSettings.LOAD_NO_CACHE
        web.loadUrl(
            homeUrl,
            mapOf("Cache-Control" to "no-cache, no-store", "Pragma" to "no-cache")
        )
    }

    private fun showMandatoryUpdate(update: UpdateInfo) {
        if (updateDialogShown || isFinishing) return
        updateDialogShown = true
        updateCheckHandler.removeCallbacks(periodicUpdateCheck)
        updateTarget = update
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(12), dp(24), dp(8))
        }
        val versions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val old = TextView(this).apply { text = "CURRENT VERSION\n" + BuildConfig.VERSION_NAME; textSize = 17f; setTextColor(Color.DKGRAY); layoutParams = LinearLayout.LayoutParams(0, -2, 1f) }
        val arrow = TextView(this).apply { text = " → "; textSize = 20f; setTextColor(Color.GRAY) }
        val new = TextView(this).apply { text = "NEW VERSION\n" + update.version; textSize = 17f; setTextColor(Color.rgb(22, 130, 75)); layoutParams = LinearLayout.LayoutParams(0, -2, 1f) }
        versions.addView(old); versions.addView(arrow); versions.addView(new)
        content.addView(versions)
        content.addView(TextView(this).apply { text = "Download the update directly inside Quality School."; textSize = 14f; setTextColor(Color.DKGRAY); setPadding(0, dp(18), 0, dp(12)) })
        updateProgressLabel = TextView(this).apply { text = "Ready to download"; textSize = 13f; setTextColor(Color.DKGRAY) }
        content.addView(updateProgressLabel)
        updateProgressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; progress = 0 }
        content.addView(updateProgressBar, LinearLayout.LayoutParams(-1, dp(8)).apply { topMargin = dp(8); bottomMargin = dp(8) })
        val dialog = AlertDialog.Builder(this).setTitle("Quality School update").setView(content)
            .setCancelable(false).setNegativeButton("Exit app") { _, _ -> finish() }
            .setPositiveButton("Download", null).create()
        dialog.show()
        updateProgressDialog = dialog
        updateActionButton = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
        updateActionButton?.setOnClickListener {
            val button = updateActionButton
            if (button?.text == "Install Update" && button.isEnabled) {
                pendingApkFile?.let { if (it.exists()) requestInstallPermissionOrInstall(it) }
            } else if (activeDownloadId == -1L) downloadUpdate(update)
        }
    }

    private fun downloadUpdate(update: UpdateInfo) {
        if (!isTrustedApkUrl(update.apkUrl) || !update.apkSha256.matches(Regex("(?i)^[a-f0-9]{64}$"))) {
            showUpdateDownloadError()
            return
        }
        try {
            val name = "quality-school-" + update.version + ".apk"
            pendingApkFile = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name)
            pendingApkFile?.delete()
            val request = DownloadManager.Request(Uri.parse(update.apkUrl))
                .setTitle("Quality School " + update.version)
                .setDescription("Downloading update inside Quality School")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverRoaming(false)
                .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name)
            activeDownloadId = (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            updateActionButton?.isEnabled = false
            updateActionButton?.text = "Downloading…"
            updateProgressLabel?.text = "Starting download…"
            progressHandler.removeCallbacks(progressTask)
            progressHandler.post(progressTask)
        } catch (_: Exception) {
            activeDownloadId = -1L
            showUpdateDownloadError()
        }
    }

    private fun updateDownloadProgress() {
        if (activeDownloadId == -1L) return
        val cursor = (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager)
            .query(DownloadManager.Query().setFilterById(activeDownloadId))
        var state = -1
        var done = 0L
        var size = -1L
        cursor?.use {
            if (it.moveToFirst()) {
                state = it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                done = it.getLong(it.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                size = it.getLong(it.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
            }
        }
        if (size > 0) {
            val pct = ((done * 100L) / size).toInt().coerceIn(0, 100)
            updateProgressBar?.progress = pct
            updateProgressLabel?.text = pct.toString() + "%  •  " + (done / 1024) + " KB of " + (size / 1024) + " KB"
        } else updateProgressLabel?.text = "Downloaded " + (done / 1024) + " KB"
        if (state == DownloadManager.STATUS_SUCCESSFUL) {
            progressHandler.removeCallbacks(progressTask)
            activeDownloadId = -1L
            val apk = pendingApkFile
            if (apk != null && apk.exists() && apk.length() > 0) {
                updateProgressBar?.progress = 100
                updateProgressLabel?.text = "Verifying update integrity…"
                updateActionButton?.isEnabled = false
                verifyDownloadedUpdate(apk, updateTarget?.apkSha256.orEmpty())
            } else showUpdateDownloadError()
        } else if (state == DownloadManager.STATUS_FAILED) {
            progressHandler.removeCallbacks(progressTask)
            activeDownloadId = -1L
            showUpdateDownloadError()
        }
    }

    private fun verifyDownloadedUpdate(file: File, expectedSha256: String) {
        if (!expectedSha256.matches(Regex("(?i)^[a-f0-9]{64}$"))) {
            file.delete()
            showUpdateDownloadError()
            return
        }
        updateExecutor.execute {
            val actualSha256 = try {
                val digest = MessageDigest.getInstance("SHA-256")
                file.inputStream().buffered().use { input ->
                    val buffer = ByteArray(8192)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        digest.update(buffer, 0, count)
                    }
                }
                digest.digest().joinToString("") { byte -> "%02x".format(byte.toInt() and 0xff) }
            } catch (_: Exception) {
                ""
            }
            runOnUiThread {
                if (!isFinishing && file.exists() && file.length() > 0 &&
                    actualSha256.equals(expectedSha256, ignoreCase = true)) {
                    updateProgressLabel?.text = "Download verified successfully"
                    updateActionButton?.isEnabled = true
                    updateActionButton?.text = "Install Update"
                } else {
                    file.delete()
                    pendingApkFile = null
                    showUpdateDownloadError()
                }
            }
        }
    }

    private fun handleUpdateDownloadComplete() { updateDownloadProgress() }

    private fun showUpdateDownloadError() {
        progressHandler.removeCallbacks(progressTask)
        activeDownloadId = -1L
        updateProgressDialog?.dismiss()
        updateProgressDialog = null
        AlertDialog.Builder(this).setTitle("Update download failed")
            .setMessage("The update could not be downloaded. Check your internet connection and try again.")
            .setPositiveButton("Try again") { _, _ -> updateTarget?.let { showMandatoryUpdate(it) } }
            .setNegativeButton("Exit app") { _, _ -> finish() }.setCancelable(false).show()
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
            val uri = ApkFileProvider.uriForFile(this, file)
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(installIntent)
        } catch (_: Exception) {
            AlertDialog.Builder(this)
                .setTitle("Cannot open installer")
                .setMessage("The update has downloaded, but Android could not open the installer. Please try again.")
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
        activityResumed = true
        if (waitingForInstallPermission && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            packageManager.canRequestPackageInstalls()) {
            waitingForInstallPermission = false
            pendingApkFile?.let { if (it.exists()) openPackageInstaller(it) }
        }
        // The initial launch already has its own check. Every later return checks immediately.
        if (!startupUpdateCheckPending && !waitingForInstallPermission && !updateDialogShown) {
            checkForUpdateInBackground()
        }
        scheduleNextUpdateCheck()
    }

    override fun onPause() {
        activityResumed = false
        updateCheckHandler.removeCallbacks(periodicUpdateCheck)
        super.onPause()
    }

    /** Receives only the menu-open state from the trusted school portal loaded in this WebView. */
    private inner class NavigationMenuBridge {
        @JavascriptInterface
        fun setMenuOpen(open: Boolean) {
            navigationMenuOpen = open
        }
    }

    /**
     * Track whether the portal drawer is open so the native refresh parent never
     * intercepts gestures intended for the drawer. Do not override the portal's
     * own CSS, dimensions, overflow, or button touch behavior.
     */
    private fun enableAndroidMenuScrolling(view: WebView) {
        val script = """
            (function() {
              var side = document.getElementById('side');
              if (!side) {
                try { window.KqpsNativeMenu.setMenuOpen(false); } catch (e) {}
                return;
              }
              function syncMenuState() {
                try { window.KqpsNativeMenu.setMenuOpen(side.classList.contains('open')); } catch (e) {}
              }
              syncMenuState();
              if (!side.__kqpsNativeMenuObserver && window.MutationObserver) {
                side.__kqpsNativeMenuObserver = new MutationObserver(syncMenuState);
                side.__kqpsNativeMenuObserver.observe(side, { attributes:true, attributeFilter:['class'] });
              }

              // Android WebView touch fallback: the portal's CSP bridge handles
              // delegated click events, but some WebView builds fail to deliver
              // the synthesized click after a touch on the fixed header button.
              // Handle the real touchend directly and remove the delegated
              // attribute so the same tap cannot toggle the drawer twice.
              if (!window.__kqpsAndroidMenuTouchBound) {
                window.__kqpsAndroidMenuTouchBound = true;
                var menuSelector = '.hamb, .side-menu-toggle';
                document.querySelectorAll(menuSelector).forEach(function(button) {
                  button.removeAttribute('data-csp-onclick');
                });
                document.addEventListener('touchend', function(event) {
                  var button = event.target && event.target.closest ? event.target.closest(menuSelector) : null;
                  if (!button) return;
                  event.preventDefault();
                  event.stopImmediatePropagation();
                  button.__kqpsMenuTouchAt = Date.now();
                  if (typeof window.toggleNavigationMenu === 'function') window.toggleNavigationMenu();
                }, { capture:true, passive:false });
                document.addEventListener('click', function(event) {
                  var button = event.target && event.target.closest ? event.target.closest(menuSelector) : null;
                  if (!button) return;
                  event.preventDefault();
                  event.stopImmediatePropagation();
                  if (button.__kqpsMenuTouchAt && Date.now() - button.__kqpsMenuTouchAt < 1000) {
                    button.__kqpsMenuTouchAt = 0;
                    return;
                  }
                  if (typeof window.toggleNavigationMenu === 'function') window.toggleNavigationMenu();
                }, true);
              }
            })();
        """.trimIndent()
        view.evaluateJavascript(script, null)
    }

    // BasicDeploy injects a fixed hosting-disclaimer banner into the hosted HTML.
    // Hide only that exact platform banner; leave the school's own footer untouched.
    private fun hideBasicDeployNotice(view: WebView) {
        val script = """
            (function() {
              function hideNotice() {
                var links = document.querySelectorAll('a[href*="basicdeploy.com/report"]');
                links.forEach(function(link) {
                  var node = link;
                  for (var i = 0; node && i < 6 && node !== document.body; i++, node = node.parentElement) {
                    var text = (node.innerText || node.textContent || '').toLowerCase().replace(/\s+/g, ' ');
                    var fixed = false;
                    try { fixed = window.getComputedStyle(node).position === 'fixed'; } catch (e) {}
                    if (fixed && text.indexOf('this app is user-hosted on') >= 0 &&
                        text.indexOf('not reviewed or endorsed') >= 0 && text.indexOf('report abuse') >= 0) {
                      node.style.setProperty('display', 'none', 'important');
                      node.style.setProperty('visibility', 'hidden', 'important');
                      node.style.setProperty('pointer-events', 'none', 'important');
                      document.querySelectorAll('head style').forEach(function(style) {
                        if (/body\s*\{\s*padding-bottom:\s*2\.6em\s*\}/i.test(style.textContent || '')) style.remove();
                      });
                      return;
                    }
                  }
                });
              }
              hideNotice();
              if (!window.__kqpsBasicDeployNoticeObserver && window.MutationObserver && document.documentElement) {
                window.__kqpsBasicDeployNoticeObserver = new MutationObserver(hideNotice);
                window.__kqpsBasicDeployNoticeObserver.observe(document.documentElement, {
                  childList: true, subtree: true, characterData: true
                });
              }
            })();
        """.trimIndent()
        view.evaluateJavascript(script, null)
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

    private fun refreshCurrentPage() {
        val currentUrl = web.url ?: homeUrl
        if (currentUrl.isBlank()) return
        pullToRefreshInProgress = true
        loadingOverlay.visibility = View.GONE
        errorOverlay.visibility = View.GONE
        try {
            // Bypass cached page/resources for this refresh, then restore normal caching.
            web.settings.cacheMode = WebSettings.LOAD_NO_CACHE
            web.clearCache(false)
            web.loadUrl(currentUrl, mapOf("Cache-Control" to "no-cache", "Pragma" to "no-cache"))
        } catch (_: Exception) {
            finishPullRefresh()
            showConnectionError()
        }
    }

    private fun finishPullRefresh() {
        if (!pullToRefreshInProgress) return
        pullToRefreshInProgress = false
        web.settings.cacheMode = WebSettings.LOAD_DEFAULT
        pullRefreshLayout.finishRefresh()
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
        progressHandler.removeCallbacks(progressTask)
        updateCheckHandler.removeCallbacksAndMessages(null)
        updateProgressDialog?.dismiss()
        updateExecutor.shutdownNow()
        if (this::web.isInitialized) {
            web.removeJavascriptInterface("KqpsNativeMenu")
            web.stopLoading()
            web.destroy()
        }
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object { private const val REQUEST_INSTALL_PERMISSION = 7201 }

    private class ColorSpinner(context: android.content.Context) : View(context) {
        private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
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
    }
}


/** Lightweight native pull-to-refresh container; no AndroidX dependency required. */
private class PullToRefreshLayout(
    context: android.content.Context,
    private val onRefresh: () -> Unit,
    private val canScrollUp: () -> Boolean
) : FrameLayout(context) {
    private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
    private val triggerDistance = (96 * resources.displayMetrics.density).toInt()
    private val indicatorSize = (32 * resources.displayMetrics.density).toInt()
    private val indicator = ProgressBar(context).apply {
        isIndeterminate = true
        visibility = View.GONE
        alpha = 0f
    }
    private var downX = 0f
    private var downY = 0f
    private var dragging = false
    private var refreshing = false
    private var dragDistance = 0f
    // Keep the entire app header free from native pull-to-refresh interception.
    // Header controls (especially the hamburger button) must receive their full
    // DOWN/MOVE/UP sequence in the WebView even if a finger drifts vertically.
    private val protectedHeaderHeight = (112 * resources.displayMetrics.density).toInt()
    private var touchStartedInHeader = false

    init {
        addView(indicator, LayoutParams(indicatorSize, indicatorSize, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply {
            topMargin = (10 * resources.displayMetrics.density).toInt()
        })
    }

    override fun onInterceptTouchEvent(event: android.view.MotionEvent): Boolean {
        when (event.actionMasked) {
            android.view.MotionEvent.ACTION_DOWN -> {
                downX = event.x
                downY = event.y
                dragging = false
                touchStartedInHeader = event.y <= protectedHeaderHeight
                if (!refreshing) indicator.visibility = View.GONE
                return false
            }
            android.view.MotionEvent.ACTION_MOVE -> {
                if (refreshing) return true
                // Never let pull-to-refresh steal gestures that began in the
                // header, where the portal's navigation and account controls live.
                if (touchStartedInHeader) return false
                val dx = event.x - downX
                val dy = event.y - downY
                if (!canScrollUp() && dy > touchSlop && dy > kotlin.math.abs(dx) * 1.15f) {
                    dragging = true
                    return true
                }
            }
        }
        return refreshing
    }

    override fun onTouchEvent(event: android.view.MotionEvent): Boolean {
        when (event.actionMasked) {
            android.view.MotionEvent.ACTION_MOVE -> {
                if (refreshing) return true
                val dy = (event.y - downY).coerceAtLeast(0f)
                dragDistance = dy * 0.55f
                indicator.visibility = View.VISIBLE
                indicator.alpha = (dragDistance / triggerDistance).coerceIn(0f, 1f)
                indicator.translationY = (dragDistance - indicator.height - (10 * resources.displayMetrics.density)).coerceAtLeast(0f)
                return true
            }
            android.view.MotionEvent.ACTION_UP -> {
                if (dragging && dragDistance >= triggerDistance) {
                    refreshing = true
                    indicator.visibility = View.VISIBLE
                    indicator.alpha = 1f
                    indicator.translationY = (24 * resources.displayMetrics.density)
                    onRefresh()
                } else {
                    resetIndicator()
                }
                dragging = false
                touchStartedInHeader = false
                dragDistance = 0f
                return true
            }
            android.view.MotionEvent.ACTION_CANCEL -> {
                resetIndicator()
                dragging = false
                touchStartedInHeader = false
                dragDistance = 0f
                return true
            }
        }
        return true
    }

    fun finishRefresh() {
        refreshing = false
        resetIndicator()
    }

    private fun resetIndicator() {
        indicator.animate().cancel()
        indicator.animate().translationY(0f).alpha(0f).setDuration(150L).withEndAction {
            if (!refreshing) indicator.visibility = View.GONE
        }.start()
    }
}
