import 'dart:typed_data';
import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Talks to the same ERP API as the web app (`/api/v1`). Every permission check is still
/// enforced by the server — the app only hides what the user cannot use.
class Api {
  Api._();
  static final Api i = Api._();

  /// Default server: `adb reverse tcp:4000 tcp:4000` makes the PC's API reachable as localhost on the phone.
  /// Build with `--dart-define=ERP_SERVER=https://your-app.onrender.com` to bake in the hosted address.
  static const defaultServer = String.fromEnvironment('ERP_SERVER', defaultValue: 'http://localhost:4000');
  static const _tokenKey = 'erp.token';
  static const _serverKey = 'erp.server';

  final _secure = const FlutterSecureStorage();
  late Dio dio;
  String server = defaultServer;
  String? token;
  void Function()? onUnauthorized;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_serverKey);
    // a build with a hosted ERP_SERVER replaces an old saved localhost address
    server = saved == null || (saved.contains('localhost') && !defaultServer.contains('localhost')) ? defaultServer : saved;
    token = await _secure.read(key: _tokenKey);
    _build();
  }

  void _build() {
    dio = Dio(BaseOptions(
      baseUrl: '${server.replaceAll(RegExp(r'/+$'), '')}/api/v1',
      connectTimeout: const Duration(seconds: 30),
      receiveTimeout: const Duration(seconds: 120),
      headers: {'Accept': 'application/json'},
    ));
    dio.interceptors.add(InterceptorsWrapper(
      onRequest: (o, h) {
        if (token != null) o.headers['Authorization'] = 'Bearer $token';
        h.next(o);
      },
      onError: (e, h) {
        if (e.response?.statusCode == 401 && !e.requestOptions.path.contains('/auth/login')) onUnauthorized?.call();
        h.next(e);
      },
    ));
  }

  Future<void> setServer(String url) async {
    var u = url.trim();
    if (u.isEmpty) u = defaultServer;
    // no scheme: plain http for this PC / LAN addresses, https for hosted ones (Render redirects http)
    if (!u.startsWith('http')) u = RegExp(r'^(localhost|127\.|10\.|192\.168\.|172\.|100\.)').hasMatch(u) ? 'http://$u' : 'https://$u';
    server = u.replaceAll(RegExp(r'/+$'), '');
    (await SharedPreferences.getInstance()).setString(_serverKey, server);
    _build();
  }

  Future<void> setToken(String? t) async {
    token = t;
    if (t == null) {
      await _secure.delete(key: _tokenKey);
    } else {
      await _secure.write(key: _tokenKey, value: t);
    }
  }

  /// Checks that the server answers (used on the sign-in screen).
  Future<bool> ping() async {
    try {
      // a free hosted server may need ~1 minute to wake up after being idle
      final r = await Dio(BaseOptions(connectTimeout: const Duration(seconds: 20), receiveTimeout: const Duration(seconds: 90))).get('$server/api/health');
      return r.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  Future<dynamic> get(String path, [Map<String, dynamic>? query]) async =>
      (await dio.get(path, queryParameters: _clean(query))).data;
  Future<dynamic> post(String path, [Object? body, CancelToken? cancel]) async =>
      (await dio.post(path, data: body, cancelToken: cancel)).data;
  Future<dynamic> put(String path, [Object? body]) async => (await dio.put(path, data: body)).data;
  /// Raw bytes (PDF downloads).
  Future<Uint8List> bytes(String path, [Map<String, dynamic>? query]) async =>
      Uint8List.fromList((await dio.get<List<int>>(path, queryParameters: _clean(query), options: Options(responseType: ResponseType.bytes))).data ?? const []);
  Future<dynamic> patch(String path, [Object? body]) async => (await dio.patch(path, data: body)).data;
  Future<dynamic> delete(String path, [Object? body]) async => (await dio.delete(path, data: body)).data;

  Map<String, dynamic>? _clean(Map<String, dynamic>? q) {
    if (q == null) return null;
    final m = <String, dynamic>{};
    q.forEach((k, v) {
      if (v != null && v != '') m[k] = v;
    });
    return m;
  }
}

/// Human-readable message from any API error (same wording the web app shows).
String errorText(Object e) {
  if (e is DioException) {
    if (e.type == DioExceptionType.cancel) return 'Stopped.';
    final data = e.response?.data;
    if (data is Map && data['error'] is Map) {
      final err = data['error'] as Map;
      final details = err['details'];
      if (details is List && details.isNotEmpty) {
        final first = details.first;
        if (first is Map && first['message'] != null) return '${err['message']}: ${first['message']}';
      }
      if (err['message'] != null) return err['message'].toString();
    }
    if (e.type == DioExceptionType.connectionTimeout || e.type == DioExceptionType.connectionError) {
      return 'Cannot reach the server at ${Api.i.server}. Check the server address in Settings and that the ERP server is running.';
    }
    if (e.response?.statusCode == 403) return 'You do not have permission for this.';
    return e.message ?? 'Request failed';
  }
  return e.toString();
}
