import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class Api {
  Api._();
  static final Api instance = Api._();
  static const baseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: 'https://4ebwo9yw.basicdeploy.com');
  final secure = const FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );
  late final Dio dio;

  Future<void> init() async {
    dio = Dio(BaseOptions(
      baseUrl: baseUrl,
      connectTimeout: const Duration(seconds: 20),
      receiveTimeout: const Duration(seconds: 30),
      headers: {'Accept': 'application/json'},
    ));
    dio.interceptors.add(_SecureSessionCookieInterceptor(secure));
  }

  Future<Map<String, dynamic>> login(String username, String password) async {
    final response = await dio.post('/api/login', data: {'identifier': username.trim(), 'password': password});
    return Map<String, dynamic>.from(response.data as Map);
  }
  Future<Map<String, dynamic>> me() async => Map<String, dynamic>.from((await dio.get('/api/me')).data as Map);
  Future<Map<String, dynamic>> dashboard() async => Map<String, dynamic>.from((await dio.get('/api/dashboard')).data as Map);
  Future<List<dynamic>> students({String className = '', String search = ''}) async => List<dynamic>.from((await dio.get('/api/students', queryParameters: {'className': className, 'search': search})).data as List);
  Future<Map<String, dynamic>> attendance(String className, String date) async => Map<String, dynamic>.from((await dio.get('/api/attendance', queryParameters: {'className': className, 'date': date})).data as Map);
  Future<void> saveAttendance({required String className, required String date, required int year, required String term, required List<Map<String, dynamic>> records}) async {
    await dio.post('/api/attendance', data: {'className': className, 'date': date, 'academicYear': year, 'term': term, 'records': records});
  }
  Future<void> logout() async { try { await dio.post('/api/logout'); } finally { await secure.delete(key: _SecureSessionCookieInterceptor.storageKey); } }
}


// Keep the Express session identifier in Android Keystore-backed encrypted storage,
// never in a plain application-support cookie file.
class _SecureSessionCookieInterceptor extends Interceptor {
  _SecureSessionCookieInterceptor(this.storage);
  static const storageKey = 'kqps_express_session_cookie';
  final FlutterSecureStorage storage;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    final cookie = await storage.read(key: storageKey);
    if (cookie != null && cookie.isNotEmpty) {
      options.headers['Cookie'] = cookie;
    }
    handler.next(options);
  }

  @override
  void onResponse(Response response, ResponseInterceptorHandler handler) async {
    final setCookies = response.headers['set-cookie'] ?? const <String>[];
    String? sessionCookie;
    for (final header in setCookies) {
      final match = RegExp(r'(^|,\s*)(kqps\.sid=[^;,\s]+|connect\.sid=[^;,\s]+)').firstMatch(header);
      if (match != null) {
        final candidate = match.group(2)!;
        if (candidate.startsWith('kqps.sid=')) {
          sessionCookie = candidate;
          break;
        }
        sessionCookie ??= candidate;
      }
    }
    if (sessionCookie != null) {
      await storage.write(key: storageKey, value: sessionCookie);
    }
    handler.next(response);
  }
}
