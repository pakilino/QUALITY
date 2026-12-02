import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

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
  Timer? readinessTimer;
  bool loading = true;
  bool failed = false;

  @override
  void initState() {
    super.initState();
    controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel('NativeActions', onMessageReceived: (message) => _handleNativeAction(message.message))
      ..setBackgroundColor(Colors.white)
      ..setNavigationDelegate(NavigationDelegate(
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
            return document.title === 'Class Teachers Marks System' &&
              (visible(auth) || visible(app));
          })()
        ''');
        final ready = result == true || result.toString() == 'true';
        if (ready && mounted) {
          timer.cancel();
          setState(() => loading = false);
        }
      } catch (_) {
        // The page may still be the container wake-up response. Keep polling.
      }
    });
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
                  child: const Text(
                    'Version: v1.0.0  |  Developer: ED TECH SOLUTIONS',
                    textAlign: TextAlign.center,
                    style: TextStyle(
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
