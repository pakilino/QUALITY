import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

const appUrl = 'https://4ebwo9yw.basicdeploy.com';

void main() => runApp(const SchoolWebApp());

class SchoolWebApp extends StatelessWidget {
  const SchoolWebApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'General School System',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff174a78)),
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
  int progress = 0;
  bool failed = false;
  bool canGoBack = false;

  @override
  void initState() {
    super.initState();
    controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xfff5f7fa))
      ..setNavigationDelegate(NavigationDelegate(
        onProgress: (value) => setState(() => progress = value),
        onPageStarted: (_) => setState(() { failed = false; progress = 0; }),
        onPageFinished: (_) async {
          final back = await controller.canGoBack();
          if (mounted) setState(() { progress = 100; canGoBack = back; });
        },
        onWebResourceError: (error) {
          if (error.isForMainFrame == true && mounted) setState(() => failed = true);
        },
        onNavigationRequest: (request) async {
          final uri = Uri.tryParse(request.url);
          if (uri == null || uri.scheme != 'https') {
            return NavigationDecision.prevent;
          }
          const trustedHosts = {'4ebwo9yw.basicdeploy.com', 'accounts.google.com'};
          if (trustedHosts.contains(uri.host.toLowerCase()) && uri.port == 443) {
            return NavigationDecision.navigate;
          }
          await launchUrl(uri, mode: LaunchMode.externalApplication);
          return NavigationDecision.prevent;
        },
      ))
      ..loadRequest(Uri.parse(appUrl));
  }

  Future<bool> handleBack() async {
    if (await controller.canGoBack()) {
      await controller.goBack();
      return false;
    }
    return true;
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, result) async {
          if (!didPop && await handleBack() && context.mounted) {
            // At the home page, allow the operating system to handle the next back action.
            SystemNavigator.pop();
          }
        },
        child: Scaffold(
          body: SafeArea(
            child: Stack(children: [
              WebViewWidget(controller: controller),
              if (progress < 100 && !failed)
                Align(
                  alignment: Alignment.topCenter,
                  child: LinearProgressIndicator(value: progress == 0 ? null : progress / 100),
                ),
              if (failed)
                ColoredBox(
                  color: const Color(0xfff5f7fa),
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.all(28),
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        const Icon(Icons.cloud_off_outlined, size: 54),
                        const SizedBox(height: 16),
                        const Text('Unable to connect', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 8),
                        const Text('Check your internet connection and try again.'),
                        const SizedBox(height: 20),
                        FilledButton.icon(
                          onPressed: () { setState(() { failed = false; progress = 0; }); controller.reload(); },
                          icon: const Icon(Icons.refresh), label: const Text('Retry'),
                        ),
                      ]),
                    ),
                  ),
                ),
            ]),
          ),
        ),
      );
}
