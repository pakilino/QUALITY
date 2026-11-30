import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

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
        onPageFinished: (_) => _waitForSchoolApp(),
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
        ),
      );
}
