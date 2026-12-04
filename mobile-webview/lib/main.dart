import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'dart:io';


import 'package:http/http.dart' as http;
import 'package:google_sign_in/google_sign_in.dart';
import 'package:open_filex/open_filex.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:printing/printing.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

const appUrl = 'https://g2ltnqu5.basicdeploy.com';
const appBlue = Color(0xff214bd0);

void main() => runApp(const SchoolWebApp());

class SchoolWebApp extends StatelessWidget {
  const SchoolWebApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'KabaleQuality',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: appBlue),
          useMaterial3: true,
        ),
        home: const SchoolWebView(),
      );
}

class SchoolWebView extends StatefulWidget {
  const SchoolWebView({super.key});

  @override
  State<SchoolWebView> createState() => _SchoolWebViewState();
}

class _SchoolWebViewState extends State<SchoolWebView> {
  late final WebViewController controller;
  bool _googleSignInInitialized = false;
  bool _nativeSignInInProgress = false;
  Timer? readinessTimer;
  bool loading = true;
  bool failed = false;
  bool updateCheckComplete = false;
  bool updateRequired = false;
  String appVersion = '';

  @override
  void initState() {
    super.initState();
    _loadAppVersion();
    // Check for updates independently of WebView readiness.
    Future<void>.delayed(const Duration(seconds: 2), () {
      if (mounted) _checkForUpdates();
    });
    controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel('NativeActions', onMessageReceived: (message) => _handleNativeAction(message.message))
      ..setBackgroundColor(Colors.white)
      ..setNavigationDelegate(NavigationDelegate(
        onNavigationRequest: (request) {
          final uri = Uri.tryParse(request.url);
          if (uri != null && uri.host == 'g2ltnqu5.basicdeploy.com' && uri.path == '/auth/google') {
            _startNativeGoogleSignIn();
            return NavigationDecision.prevent;
          }
          return NavigationDecision.navigate;
        },
        onPageStarted: (_) {
          readinessTimer?.cancel();
          if (mounted) {
            setState(() {
              loading = true;
              failed = false;
            });
          }
        },
        onPageFinished: (_) {
          _installNativeBridge();
          _waitForSchoolApp();
        },
        onWebResourceError: (error) {
          if (error.isForMainFrame == true && mounted) {
            readinessTimer?.cancel();
            setState(() {
              loading = false;
              failed = true;
            });
          }
        },
      ))
      ..loadRequest(Uri.parse(appUrl));

    // Android WebView needs a host-provided file chooser for HTML imports.
    if (controller.platform is AndroidWebViewController) {
      final androidController = controller.platform as AndroidWebViewController;
      androidController.setOnShowFileSelector((params) async {
        try {
          final result = await FilePicker.platform.pickFiles(
            type: FileType.any,
            allowMultiple: params.mode == FileSelectorMode.openMultiple,
          );
          if (result == null) return <String>[];
          return result.files.where((file) => file.path != null)
              .map((file) => Uri.file(file.path!).toString()).toList();
        } catch (_) {
          return <String>[];
        }
      });
    }
  }


  Future<void> _startNativeGoogleSignIn() async {
    if (_nativeSignInInProgress) return;
    _nativeSignInInProgress = true;
    if (mounted) setState(() { loading = true; failed = false; });
    try {
      final configResponse = await http.get(
        Uri.parse('$appUrl/api/auth/google/native-config'),
        headers: const {'Accept': 'application/json', 'Cache-Control': 'no-cache'},
      ).timeout(const Duration(seconds: 20));
      if (configResponse.statusCode != 200) {
        throw Exception('Google sign-in is not configured for this Android app (HTTP ${configResponse.statusCode}).');
      }
      final config = jsonDecode(configResponse.body) as Map<String, dynamic>;
      final serverClientId = config['serverClientId'] as String?;
      if (serverClientId == null || serverClientId.isEmpty) {
        throw Exception('The Google Android sign-in configuration is incomplete.');
      }

      final googleSignIn = GoogleSignIn.instance;
      if (!_googleSignInInitialized) {
        await googleSignIn.initialize(serverClientId: serverClientId);
        _googleSignInInitialized = true;
      }

      final account = await googleSignIn.authenticate();
      final idToken = account.authentication.idToken;
      if (idToken == null || idToken.isEmpty) {
        throw Exception('Google did not provide a verified identity token. Check the Android OAuth configuration.');
      }

      // Android WebView does not reliably apply custom headers to POST requests.
      // Send a URL-encoded body, which Android WebView posts using its default
      // application/x-www-form-urlencoded content type.
      final formBody = 'idToken=${Uri.encodeQueryComponent(idToken)}';
      await controller.loadRequest(
        Uri.parse('$appUrl/auth/google/native'),
        method: LoadRequestMethod.post,
        body: Uint8List.fromList(utf8.encode(formBody)),
      );
    } catch (error) {
      if (mounted) {
        setState(() => loading = false);
        final message = error.toString().toLowerCase().contains('canceled')
            ? 'Google sign-in was cancelled.'
            : 'Google sign-in failed: $error';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(message), duration: const Duration(seconds: 7)),
        );
      }
    } finally {
      _nativeSignInInProgress = false;
    }
  }

  Future<void> _loadAppVersion() async {
    try {
      final info = await PackageInfo.fromPlatform();
      if (mounted) setState(() => appVersion = info.version);
    } catch (_) {
      // Keep the footer available even if package metadata cannot be read.
    }
  }

  // Bridge browser-only WebView actions to Android native file and print APIs.
  Future<void> _installNativeBridge() async {
    try {
      await controller.runJavaScript(r'''
        (() => {
          if (window.__kabaleNativeBridge) return;
          window.__kabaleNativeBridge = true;
          const send = (data) => {
            try { NativeActions.postMessage(JSON.stringify(data)); } catch (_) {}
          };
          const sendBlob = (blob, filename, forcePrint = false) => {
            const reader = new FileReader();
            reader.onload = () => {
              const isPdf = forcePrint || blob.type === 'application/pdf' ||
                /\.pdf(?:$|[?#])/i.test(filename || '');
              send({
                type: isPdf ? 'printPdf' : 'download',
                filename: filename || 'export',
                data: String(reader.result || '').split(',')[1] || ''
              });
            };
            reader.onerror = () => send({type: 'error', message: 'Could not read exported file.'});
            reader.readAsDataURL(blob);
          };
          const fetchPopupDocument = async (url) => {
            try {
              const response = await fetch(url, {credentials: 'include'});
              if (!response.ok) throw new Error('Could not open PDF');
              const blob = await response.blob();
              sendBlob(blob, 'KabaleQuality_Report.pdf', blob.type === 'application/pdf');
            } catch (_) {
              send({type: 'open', url: String(url)});
            }
          };
          const fetchDownload = async (url, filename) => {
            try {
              const response = await fetch(url, {credentials: 'include'});
              if (!response.ok) throw new Error('Download failed');
              sendBlob(await response.blob(), filename);
            } catch (_) { send({type: 'open', url: String(url)}); }
          };
          document.addEventListener('click', (event) => {
            const a = event.target && event.target.closest ? event.target.closest('a[download]') : null;
            if (!a) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            fetchDownload(a.href, a.getAttribute('download') || 'export');
          }, true);
          const oldOpen = window.open;
          window.open = function(url, name, features) {
            if (url && url !== 'about:blank') {
              if (/^(blob:|data:)/i.test(String(url))) fetchPopupDocument(url);
              else send({type: 'open', url: String(url)});
              return null;
            }
            if (!url || url === 'about:blank') {
              let html = '';
              const doc = {
                open: () => {},
                write: (v) => { html += String(v); },
                writeln: (v) => { html += String(v) + '\n'; },
                close: () => {}
              };
              const popupLocation = {
                _href: '',
                get href() { return this._href; },
                set href(v) {
                  this._href = String(v);
                  if (this._href) fetchPopupDocument(this._href);
                }
              };
              return {
                document: doc, focus: () => {}, close: () => {},
                print: () => send({type: 'print', html, baseUrl: location.href}),
                get location() { return popupLocation; },
                set location(v) { popupLocation.href = typeof v === 'string' ? v : v.href; }
              };
            }
            return oldOpen ? oldOpen.call(window, url, name, features) : null;
          };
          window.print = () => send({
            type: 'print', html: document.documentElement.outerHTML, baseUrl: location.href
          });
        })();
      ''');
      final packageInfo = await PackageInfo.fromPlatform();
      await controller.runJavaScript(
        'window.KQPS_NATIVE_APP_VERSION = ${jsonEncode(packageInfo.version)};',
      );
    } catch (_) {
      // Retry after the next page navigation.
    }
  }

  Future<void> _handleNativeAction(String message) async {
    try {
      final data = jsonDecode(message) as Map<String, dynamic>;
      switch (data['type']) {
        case 'download':
          final encoded = data['data'] as String? ?? '';
          if (encoded.isEmpty) return;
          final rawName = (data['filename'] as String?) ?? 'export';
          final filename = rawName.replaceAll(RegExp(r'[\\\\/:*?"<>|]'), '_');
          await FilePicker.platform.saveFile(
            dialogTitle: 'Save exported file',
            fileName: filename.isEmpty ? 'export' : filename,
            bytes: Uint8List.fromList(base64Decode(encoded)),
          );
          break;
        case 'printPdf':
          final encodedPdf = data['data'] as String? ?? '';
          if (encodedPdf.isEmpty) return;
          final pdfBytes = Uint8List.fromList(base64Decode(encodedPdf));
          await Printing.layoutPdf(
            name: 'KabaleQuality_Report.pdf',
            onLayout: (_) async => pdfBytes,
          );
          break;
        case 'print':
          var html = data['html'] as String? ?? '';
          final baseUrl = data['baseUrl'] as String? ?? appUrl;
          if (!html.toLowerCase().contains('<base ')) {
            final headTag = RegExp(r'<head[^>]*>', caseSensitive: false).firstMatch(html);
            if (headTag != null) {
              html = html.replaceRange(
                headTag.end,
                headTag.end,
                '<base href="$baseUrl">',
              );
            }
          }
          final pdf = await Printing.convertHtml(html: html);
          await Printing.layoutPdf(
            name: 'KabaleQuality_Report.pdf',
            onLayout: (_) async => pdf,
          );
          break;
        case 'open':
          final url = data['url'] as String?;
          if (url != null && url.isNotEmpty) await controller.loadRequest(Uri.parse(url));
          break;
        case 'error':
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(content: Text(data['message'] as String? ?? 'Action failed')),
            );
          }
          break;
      }
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not complete this action: $error')),
        );
      }
    }
  }

  // The BasicDeploy wake-up response is not the school application.
  // Keep the native loading screen visible until the real login or app
  // interface is present in the WebView document.
  void _waitForSchoolApp() {
    readinessTimer?.cancel();
    readinessTimer = Timer.periodic(const Duration(milliseconds: 600), (timer) async {
      if (!mounted || failed || !loading) {
        timer.cancel();
        return;
      }

      try {
        final result = await controller.runJavaScriptReturningResult(r'''
          (() => {
            const auth = document.getElementById('auth');
            const app = document.getElementById('app');
            const visible = (element) => element &&
              !element.classList.contains('hidden') &&
              getComputedStyle(element).display !== 'none';
            if (document.title === 'Google sign-in failed' ||
                document.title === 'Account not approved') return 'auth-error';
            return document.title === 'Class Teachers Marks System' &&
              (visible(auth) || visible(app));
          })()
        ''');
        if (result.toString() == 'auth-error') {
          timer.cancel();
          if (mounted) setState(() => loading = false);
          return;
        }
        final ready = result == true || result.toString() == 'true';
        if (ready && mounted && updateCheckComplete && !updateRequired) {
          timer.cancel();
          setState(() => loading = false);
        }
      } catch (_) {
        // The page may still be the container wake-up response. Keep polling.
      }
    });
  }

  // Check GitHub Releases and report whether this app is current or needs an update.
  Future<void> _checkForUpdates() async {
    try {
      const headers = {
        'Accept': 'application/vnd.github+json',
        'Cache-Control': 'no-cache',
        'User-Agent': 'KabaleQuality-Android-App',
      };

      var response = await http.get(
        Uri.parse('https://api.github.com/repos/pakilino/QUALITY/releases/latest'),
        headers: headers,
      ).timeout(const Duration(seconds: 20));

      // GitHub can occasionally return 404 for the latest-release route.
      // Fall back to the public releases list and use its newest published release.
      dynamic decodedRelease;
      if (response.statusCode == 404) {
        response = await http.get(
          Uri.parse('https://api.github.com/repos/pakilino/QUALITY/releases?per_page=1'),
          headers: headers,
        ).timeout(const Duration(seconds: 20));

        if (response.statusCode == 200) {
          final releases = jsonDecode(response.body);
          if (releases is List && releases.isNotEmpty) {
            decodedRelease = releases.first;
          }
        }
      } else if (response.statusCode == 200) {
        decodedRelease = jsonDecode(response.body);
      }

      if (response.statusCode != 200 || decodedRelease is! Map<String, dynamic>) {
        throw Exception('GitHub update check failed (HTTP ${response.statusCode}). Please try again.');
      }

      final release = decodedRelease;
      final latestTag = (release['tag_name'] as String? ?? '').replaceFirst(RegExp(r'^v'), '');
      final assets = release['assets'] as List<dynamic>? ?? const <dynamic>[];
      String? downloadUrl;
      for (final item in assets) {
        if (item is Map && item['name'] == 'app-release.apk') {
          downloadUrl = item['browser_download_url'] as String?;
          break;
        }
      }

      if (latestTag.isEmpty || downloadUrl == null || downloadUrl.isEmpty) {
        throw Exception('The latest GitHub release has no app-release.apk asset');
      }

      final info = await PackageInfo.fromPlatform();
      if (!mounted) return;

      final versionComparison = _compareVersions(latestTag, info.version);
      if (versionComparison <= 0) {
        updateCheckComplete = true;
        if (mounted) _waitForSchoolApp();
        final isLatestVersion = versionComparison == 0;
        await showDialog<void>(
          context: context,
          builder: (dialogContext) => AlertDialog(
            title: Text(isLatestVersion ? 'You are up to date' : 'App version is current'),
            content: Text(
              isLatestVersion
                  ? 'You are using the latest version (v' + info.version + ').'
                  : 'Installed version v' + info.version +
                      ' is newer than the latest published release (v' + latestTag + ').',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dialogContext),
                child: const Text('OK'),
              ),
            ],
          ),
        );
        return;
      }

      updateRequired = true;
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (dialogContext) => PopScope(
          canPop: false,
          child: AlertDialog(
          title: const Text('Update required'),
          content: Text(
            'Kabale Quality v' + latestTag +
            ' is available. Installed version: v' + info.version +
            '. You must install this update before using the school management system.',
          ),
          actions: [
            FilledButton(
              onPressed: () {
                Navigator.pop(dialogContext);
                _downloadAndOpenUpdate(downloadUrl!, latestTag);
              },
              child: const Text('Download and update'),
            ),
          ],
          ),
        ),
      );
    } catch (error) {
      updateCheckComplete = true;
      if (mounted) _waitForSchoolApp();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Could not check for updates: ${error.toString()}'),
            duration: const Duration(seconds: 5),
          ),
        );
      }
    }
  }

  int _compareVersions(String first, String second) {
    final a = first.split('.').map((v) => int.tryParse(v) ?? 0).toList();
    final b = second.split('.').map((v) => int.tryParse(v) ?? 0).toList();
    final count = a.length > b.length ? a.length : b.length;
    for (var i = 0; i < count; i++) {
      final left = i < a.length ? a[i] : 0;
      final right = i < b.length ? b[i] : 0;
      if (left != right) return left.compareTo(right);
    }
    return 0;
  }

  Future<void> _downloadAndOpenUpdate(String url, String version) async {
    if (!mounted) return;
    double? downloadProgress;
    var downloadedBytes = 0;
    var totalBytes = 0;
    StateSetter? refreshProgress;
    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => PopScope(
        canPop: false,
        child: StatefulBuilder(
          builder: (context, setDialogState) {
            refreshProgress = setDialogState;
            final progress = downloadProgress;
            return AlertDialog(
              title: const Text('Downloading update'),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Downloading Kabale Quality v$version. Please wait; the app cannot be used until the update is installed.'),
                  const SizedBox(height: 18),
                  LinearProgressIndicator(value: progress),
                  const SizedBox(height: 8),
                  Text(totalBytes > 0
                      ? '${(progress! * 100).toStringAsFixed(0)}%  •  ${(downloadedBytes / 1048576).toStringAsFixed(1)} MB of ${(totalBytes / 1048576).toStringAsFixed(1)} MB'
                      : '${(downloadedBytes / 1048576).toStringAsFixed(1)} MB downloaded'),
                ],
              ),
            );
          },
        ),
      ),
    );

    final client = http.Client();
    File? partialFile;
    try {
      final request = http.Request('GET', Uri.parse(url))
        ..followRedirects = true
        ..headers.addAll(const {
          'Accept': 'application/vnd.android.package-archive',
          'Cache-Control': 'no-cache',
          'User-Agent': 'KabaleQuality-Android-App',
        });

      final response = await client.send(request).timeout(
        const Duration(minutes: 3),
      );
      if (response.statusCode != 200) {
        throw Exception('GitHub APK download returned HTTP ${response.statusCode}');
      }

      final contentType = response.headers['content-type']?.toLowerCase() ?? '';
      if (contentType.contains('text/html') || contentType.contains('application/json')) {
        throw Exception('GitHub returned a web page instead of the APK file');
      }

      totalBytes = response.contentLength ?? 0;
      final directory = await getTemporaryDirectory();
      final file = File(
        directory.path + '/kabale-quality-v' + version + '.apk',
      );
      partialFile = File(file.path + '.part');
      if (await partialFile.exists()) await partialFile.delete();

      final sink = partialFile.openWrite();
      var receivedBytes = 0;
      try {
        await for (final chunk in response.stream) {
          sink.add(chunk);
          receivedBytes += chunk.length;
          downloadedBytes = receivedBytes;
          if (totalBytes > 0) downloadProgress = receivedBytes / totalBytes;
          refreshProgress?.call(() {});
        }
        await sink.flush();
      } finally {
        await sink.close();
      }

      if (receivedBytes < 4) {
        throw Exception('The downloaded APK is empty or incomplete');
      }
      if (response.contentLength != null &&
          receivedBytes != response.contentLength) {
        throw Exception(
          'Incomplete APK download: received $receivedBytes of ${response.contentLength} bytes',
        );
      }

      final check = await partialFile.open();
      final signature = await check.read(4);
      await check.close();
      if (signature.length != 4 ||
          signature[0] != 0x50 ||
          signature[1] != 0x4b) {
        throw Exception('The downloaded file is not a valid APK archive');
      }

      if (await file.exists()) await file.delete();
      final completedFile = await partialFile.rename(file.path);
      partialFile = null;

      if (!mounted) return;
      Navigator.of(context, rootNavigator: true).pop();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Download complete. Opening Android installer...')),
      );

      final result = await OpenFilex.open(
        completedFile.path,
        type: 'application/vnd.android.package-archive',
      );

      if (!mounted) return;
      if (result.type == ResultType.done) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Android installer opened. Tap Install to finish updating the app.'),
            duration: Duration(seconds: 6),
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'APK saved, but Android did not open the installer: ${result.message}. Check that this app is allowed to install unknown apps in Android Settings.',
            ),
            duration: const Duration(seconds: 10),
          ),
        );
      }
    } catch (error) {
      if (mounted) {
        Navigator.of(context, rootNavigator: true).maybePop();
        await showDialog<void>(
          context: context,
          barrierDismissible: false,
          builder: (dialogContext) => PopScope(
            canPop: false,
            child: AlertDialog(
              title: const Text('Update could not be completed'),
              content: Text('$error. The app remains locked until the update is installed.'),
              actions: [
                FilledButton(
                  onPressed: () {
                    Navigator.pop(dialogContext);
                    _downloadAndOpenUpdate(url, version);
                  },
                  child: const Text('Retry download'),
                ),
              ],
            ),
          ),
        );
      }
    } finally {
      client.close();
      if (partialFile != null && await partialFile.exists()) {
        await partialFile.delete();
      }
    }
  }
  Future<bool> handleBack() async {
    if (await controller.canGoBack()) {
      await controller.goBack();
      return false;
    }
    return true;
  }

  @override
  void dispose() {
    readinessTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, result) async {
          if (!didPop && await handleBack() && context.mounted) {
            SystemNavigator.pop();
          }
        },
        child: Scaffold(
          backgroundColor: Colors.white,
          body: SafeArea(
            child: Column(
              children: [
                Container(
                  width: double.infinity,
                  color: appBlue,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
                  child: const Text(
                    'Kabale Quality Primary School\nManagement system',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 16,
                      height: 1.2,
                      fontWeight: FontWeight.bold,
                      letterSpacing: 0.35,
                    ),
                  ),
                ),
                Expanded(
                  child: Stack(
                    children: [
                      WebViewWidget(controller: controller),
                      if (loading)
                        const Positioned.fill(
                          child: ColoredBox(
                            color: Colors.white,
                            child: Center(
                              child: SizedBox(
                                width: 42,
                                height: 42,
                                child: CircularProgressIndicator(
                                  color: appBlue,
                                  strokeWidth: 4,
                                ),
                              ),
                            ),
                          ),
                        ),
                      if (failed)
                        const Positioned.fill(
                          child: ColoredBox(
                            color: Colors.white,
                            child: Center(
                              child: Text(
                                'Connection failed',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  color: Colors.black87,
                                  fontSize: 18,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                Container(
                  width: double.infinity,
                  color: const Color(0xfff2f4f8),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                  child: Text(
                    'Version: v${appVersion.isEmpty ? '...' : appVersion}  |  Developer: ED TECH SOLUTIONS',
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: Color(0xff394150),
                      fontSize: 11,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
}
