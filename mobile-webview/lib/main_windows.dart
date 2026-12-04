import 'dart:io';

import 'package:desktop_webview_window/desktop_webview_window.dart';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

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
      home: const WindowsLauncher(),
    );
  }
}

class WindowsLauncher extends StatefulWidget {
  const WindowsLauncher({super.key});

  @override
  State<WindowsLauncher> createState() => _WindowsLauncherState();
}

class _WindowsLauncherState extends State<WindowsLauncher> {
  bool _opening = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _openSchoolSystem());
  }

  Future<void> _openSchoolSystem() async {
    if (_opening) return;
    setState(() {
      _opening = true;
      _error = null;
    });

    try {
      final support = await getApplicationSupportDirectory();
      final profile = Directory(p.join(support.path, 'KabaleQuality', 'WebView2'));
      await profile.create(recursive: true);

      final browser = await WebviewWindow.create(
        configuration: CreateConfiguration(
          title: 'KabaleQuality – School Management System',
          windowWidth: 1440,
          windowHeight: 920,
          openMaximized: true,
          titleBar: const TitleBarOptions(
            showNavigation: true,
            showReload: true,
            showTitle: true,
            showHost: true,
          ),
          windows: WindowsWebviewOptions(userDataFolder: profile.path),
        ),
      );
      await browser.launch(appUrl);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = 'Could not open KabaleQuality. $error\n\n'
            'Check that Microsoft Edge WebView2 Runtime is installed, then try again.';
      });
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xfff4f6fb),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: Card(
            elevation: 2,
            child: Padding(
              padding: const EdgeInsets.all(32),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.school, color: appBlue, size: 58),
                  const SizedBox(height: 16),
                  const Text(
                    'Kabale Quality Primary School',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 23, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'School Management System',
                    style: TextStyle(fontSize: 16, color: Colors.black54),
                  ),
                  const SizedBox(height: 22),
                  if (_opening) ...[
                    const CircularProgressIndicator(),
                    const SizedBox(height: 12),
                    const Text('Opening your school management system…'),
                  ] else
                    FilledButton.icon(
                      onPressed: _openSchoolSystem,
                      icon: const Icon(Icons.open_in_new),
                      label: const Text('Open KabaleQuality'),
                    ),
                  if (_error != null) ...[
                    const SizedBox(height: 18),
                    SelectableText(
                      _error!,
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.redAccent),
                    ),
                  ],
                  const SizedBox(height: 22),
                  const Text(
                    'Your existing online accounts, permissions and school data are used. '
                    'No separate database is created.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.black54, fontSize: 12),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'ED TECH SOLUTIONS',
                    style: TextStyle(
                      color: appBlue,
                      fontWeight: FontWeight.w600,
                      letterSpacing: 1,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
