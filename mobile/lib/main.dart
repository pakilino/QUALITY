import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'services/api.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Api.instance.init();
  runApp(const SchoolApp());
}

class SchoolApp extends StatelessWidget {
  const SchoolApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'General School System',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff174a78)),
          useMaterial3: true,
          inputDecorationTheme:
              const InputDecorationTheme(border: OutlineInputBorder()),
        ),
        home: const SessionGate(),
      );
}

class SessionGate extends StatefulWidget {
  const SessionGate({super.key});
  @override
  State<SessionGate> createState() => _SessionGateState();
}

class _SessionGateState extends State<SessionGate> {
  Map<String, dynamic>? user;
  bool loading = true;

  @override
  void initState() {
    super.initState();
    restoreSession();
  }

  Future<void> restoreSession() async {
    try {
      user = await Api.instance.me();
    } catch (_) {
      user = null;
    }
    if (mounted) setState(() => loading = false);
  }

  void signedIn(Map<String, dynamic> value) {
    setState(() => user = value);
  }

  Future<void> signedOut() async {
    await Api.instance.logout();
    if (mounted) setState(() => user = null);
  }

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    return user == null
        ? LoginScreen(onSignedIn: signedIn)
        : DashboardScreen(user: user!, onSignOut: signedOut);
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, required this.onSignedIn});
  final ValueChanged<Map<String, dynamic>> onSignedIn;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final username = TextEditingController();
  final password = TextEditingController();
  bool busy = false;
  bool hidePassword = true;
  String? error;

  Future<void> signIn() async {
    if (username.text.trim().isEmpty || password.text.isEmpty) {
      setState(() => error = 'Enter your username and password.');
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await Api.instance.login(username.text, password.text);
      final currentUser = await Api.instance.me();
      widget.onSignedIn(currentUser);
    } catch (e) {
      var message = 'Unable to sign in. Check your connection and try again.';
      if (e is DioException && e.response?.data is Map) {
        message = (e.response!.data['error'] ??
                e.response!.data['message'] ??
                message)
            .toString();
      }
      if (mounted) setState(() => error = message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    username.dispose();
    password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 440),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Icon(Icons.school,
                        size: 72, color: Color(0xff174a78)),
                    const SizedBox(height: 18),
                    Text('General School System',
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.headlineSmall),
                    const SizedBox(height: 8),
                    const Text('School Management System',
                        textAlign: TextAlign.center),
                    const SizedBox(height: 32),
                    TextField(
                      controller: username,
                      autocorrect: false,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Username',
                        prefixIcon: Icon(Icons.person_outline),
                      ),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: password,
                      obscureText: hidePassword,
                      onSubmitted: (_) => signIn(),
                      decoration: InputDecoration(
                        labelText: 'Password',
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          onPressed: () => setState(
                              () => hidePassword = !hidePassword),
                          icon: Icon(hidePassword
                              ? Icons.visibility
                              : Icons.visibility_off),
                        ),
                      ),
                    ),
                    if (error != null) ...[
                      const SizedBox(height: 12),
                      Text(error!,
                          style: const TextStyle(color: Colors.red)),
                    ],
                    const SizedBox(height: 22),
                    FilledButton(
                      onPressed: busy ? null : signIn,
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: busy
                            ? const SizedBox(
                                height: 20,
                                width: 20,
                                child: CircularProgressIndicator(
                                    strokeWidth: 2),
                              )
                            : const Text('Sign in'),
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

class DashboardScreen extends StatefulWidget {
  const DashboardScreen(
      {super.key, required this.user, required this.onSignOut});
  final Map<String, dynamic> user;
  final Future<void> Function() onSignOut;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  Map<String, dynamic>? stats;
  bool loading = true;
  String? message;

  @override
  void initState() {
    super.initState();
    loadDashboard();
  }

  Future<void> loadDashboard() async {
    setState(() {
      loading = true;
      message = null;
    });
    try {
      stats = await Api.instance.dashboard();
    } catch (_) {
      message = 'Dashboard statistics are temporarily unavailable.';
    }
    if (mounted) setState(() => loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final name = (widget.user['full_name'] ??
            widget.user['username'] ??
            'Staff')
        .toString();
    final role = (widget.user['role'] ?? 'Staff').toString();
    final assignedClass = widget.user['assigned_class']?.toString();
    final assignedStream = widget.user['assigned_stream']?.toString();
    final assignment = [
      if (assignedClass != null && assignedClass.isNotEmpty) assignedClass,
      if (assignedStream != null && assignedStream.isNotEmpty)
        assignedStream,
    ].join(' · ');

    return Scaffold(
      appBar: AppBar(
        title: const Text('School Dashboard'),
        actions: [
          IconButton(
              tooltip: 'Refresh',
              onPressed: loadDashboard,
              icon: const Icon(Icons.refresh)),
          IconButton(
              tooltip: 'Sign out',
              onPressed: () => widget.onSignOut(),
              icon: const Icon(Icons.logout)),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: loadDashboard,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text('Welcome, $name',
                style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 6),
            Text(role),
            if (assignment.isNotEmpty) Text(assignment),
            const SizedBox(height: 24),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('School overview',
                        style: Theme.of(context).textTheme.titleLarge),
                    const SizedBox(height: 16),
                    if (loading)
                      const Center(child: CircularProgressIndicator())
                    else if (message != null)
                      Text(message!)
                    else
                      Wrap(
                        spacing: 12,
                        runSpacing: 12,
                        children: [
                          _stat('Pupils', stats?['students'] ?? '—',
                              Icons.people),
                          _stat('Assessments',
                              stats?['assessments'] ?? '—', Icons.assignment),
                          _stat('Marks', stats?['marks'] ?? '—',
                              Icons.edit_note),
                        ],
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            const Card(
              child: Padding(
                padding: EdgeInsets.all(18),
                child: Text(
                    'Your account permissions and access to school records are managed by the existing school system.'),
              ),
            ),
            const SizedBox(height: 12),
            const Text(
              'Stage 1 includes secure sign-in, session restoration and the school dashboard. Additional modules will be added in later releases.',
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }

  Widget _stat(String label, Object value, IconData icon) => SizedBox(
        width: 145,
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            borderRadius: BorderRadius.circular(12),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(icon),
              const SizedBox(height: 8),
              Text('$value',
                  style: Theme.of(context).textTheme.headlineMedium),
              Text(label),
            ],
          ),
        ),
      );
}
