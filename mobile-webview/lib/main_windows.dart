import 'package:flutter/material.dart';
import 'package:webview_cef/webview_cef.dart';

const appUrl = 'https://g2ltnqu5.basicdeploy.com';
const appBlue = Color(0xff214bd0);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const KabaleQualityWindowsApp());
}

class KabaleQualityWindowsApp extends StatelessWidget {
  const KabaleQualityWindowsApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'KabaleQuality',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: appBlue),
        useMaterial3: true,
      ),
      home: const SchoolBrowser(),
    );
  }
}

class SchoolBrowser extends StatefulWidget {
  const SchoolBrowser({super.key});

  @override
  State<SchoolBrowser> createState() => _SchoolBrowserState();
}

class _SchoolBrowserState extends State<SchoolBrowser> {
  late final WebViewController _controller;
  bool _starting = true;
  String? _error;
  String _pageTitle = 'KabaleQuality – School Management System';
  String _currentUrl = appUrl;

  @override
  void initState() {
    super.initState();
    _controller = WebviewManager().createWebView(
      loading: const Center(
        child: CircularProgressIndicator(color: appBlue),
      ),
    );
    _initializeBrowser();
  }

  Future<void> _initializeBrowser() async {
    try {
      await WebviewManager().initialize();
      _controller.setWebviewListener(WebviewEventsListener(
        onTitleChanged: (title) {
          if (mounted) setState(() => _pageTitle = title);
        },
        onUrlChanged: (url) {
          if (mounted) setState(() => _currentUrl = url);
        },
        onLoadStart: (_, url) {
          if (mounted) setState(() {
            _currentUrl = url;
            _starting = true;
            _error = null;
          });
        },
        onLoadEnd: (_, url) {
          if (mounted) setState(() {
            _currentUrl = url;
            _starting = false;
          });
        },
      ));
      await _controller.initialize(appUrl);
      if (mounted) setState(() => _starting = false);
    } catch (error) {
      if (mounted) setState(() {
        _starting = false;
        _error = 'KabaleQuality could not be opened. $error';
      });
    }
  }

  Future<void> _reload() async {
    try {
      await _controller.reload();
    } catch (error) {
      if (mounted) setState(() => _error = 'Reload failed: $error');
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    WebviewManager().quit();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xfff4f6fb),
      body: SafeArea(
        child: Column(
          children: [
            Material(
              color: appBlue,
              child: SizedBox(
                height: 58,
                child: Row(
                  children: [
                    const SizedBox(width: 18),
                    const Icon(Icons.school, color: Colors.white, size: 28),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        _pageTitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Back',
                      onPressed: () => _controller.goBack(),
                      icon: const Icon(Icons.arrow_back, color: Colors.white),
                    ),
                    IconButton(
                      tooltip: 'Forward',
                      onPressed: () => _controller.goForward(),
                      icon: const Icon(Icons.arrow_forward, color: Colors.white),
                    ),
                    IconButton(
                      tooltip: 'Reload',
                      onPressed: _reload,
                      icon: const Icon(Icons.refresh, color: Colors.white),
                    ),
                    const SizedBox(width: 8),
                  ],
                ),
              ),
            ),
            Expanded(
              child: Stack(
                children: [
                  Positioned.fill(
                    child: ValueListenableBuilder<bool>(
                      valueListenable: _controller,
                      builder: (context, ready, _) => ready
                          ? _controller.webviewWidget
                          : _controller.loadingWidget,
                    ),
                  ),
                  if (_starting && _error == null)
                    const Positioned(
                      top: 12,
                      right: 16,
                      child: SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                    ),
                  if (_error != null)
                    Positioned.fill(
                      child: ColoredBox(
                        color: Colors.white,
                        child: Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 620),
                            child: Padding(
                              padding: const EdgeInsets.all(28),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(Icons.cloud_off, size: 52, color: appBlue),
                                  const SizedBox(height: 16),
                                  const Text(
                                    'Unable to connect',
                                    style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
                                  ),
                                  const SizedBox(height: 10),
                                  SelectableText(_error!, textAlign: TextAlign.center),
                                  const SizedBox(height: 20),
                                  FilledButton.icon(
                                    onPressed: _initializeBrowser,
                                    icon: const Icon(Icons.refresh),
                                    label: const Text('Try again'),
                                  ),
                                ],
                              ),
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
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Text(
                'ED TECH SOLUTIONS  •  $_currentUrl',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Color(0xff394150), fontSize: 11),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
