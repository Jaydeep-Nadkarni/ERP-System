import 'package:dio/dio.dart';
import 'package:flutter/material.dart';

import 'api.dart';
import 'fingerprint.dart';

/// Lets a sign-out close every open screen, wherever it was triggered.
final navKey = GlobalKey<NavigatorState>();

class AppUser {
  final Map<String, dynamic> raw;
  AppUser(this.raw);
  int get id => raw['id'] as int;
  String get fullName => (raw['fullName'] ?? raw['username'] ?? '').toString();
  String get username => (raw['username'] ?? '').toString();
  String get roleName => (raw['role']?['name'] ?? '').toString();
  String get roleCode => (raw['role']?['code'] ?? '').toString();
  String? get departmentName => raw['department']?['name']?.toString();
  String? get departmentCode => raw['department']?['code']?.toString();
  bool get mustChangePassword => raw['mustChangePassword'] == true;
  Set<String> get permissions => ((raw['permissions'] as List?) ?? const []).map((e) => e.toString()).toSet();
  String get initials => fullName.split(' ').where((s) => s.isNotEmpty).take(2).map((s) => s[0].toUpperCase()).join();
}

/// Signed-in user + permissions. `can(a, b)` = has ANY of the permissions (same rule as the web sidebar).
class Auth extends ChangeNotifier {
  AppUser? user;
  Map<String, dynamic> meta = {};
  bool restoring = true;

  /// The sign-in screen may ask for the fingerprint by itself (session expired, not signed out by hand).
  bool autoPrompt = true;

  /// Offer to turn on fingerprint sign-in (after the first password sign-in on this phone).
  bool offerFingerprint = false;

  Auth() {
    Api.i.onUnauthorized = () {
      if (user != null) logout(local: true);
    };
  }

  bool can(String p, [String? p2, String? p3, String? p4]) {
    final u = user;
    if (u == null) return false;
    if (u.roleCode == 'SUPER_ADMIN' || u.permissions.contains('*')) return true;
    return [p, p2, p3, p4].whereType<String>().any(u.permissions.contains);
  }

  bool canAny(List<String> ps) => ps.isEmpty || ps.any((p) => can(p));

  bool get aiEnabled => meta['ai']?['enabled'] != false;

  Future<void> restore() async {
    restoring = true;
    notifyListeners();
    try {
      if (Api.i.token != null) {
        user = AppUser(Map<String, dynamic>.from(await Api.i.get('/auth/me')));
        await loadMeta();
      }
    } catch (e) {
      user = null;
      if (e is DioException && e.response == null) autoPrompt = false; // no connection: wait for the user
    }
    restoring = false;
    notifyListeners();
  }

  Future<void> loadMeta() async {
    try {
      meta = Map<String, dynamic>.from(await Api.i.get('/meta'));
    } catch (_) {}
  }

  Future<void> login(String username, String password) async {
    final r = await Api.i.post('/auth/login', {'username': username.trim(), 'password': password});
    await _accept(r);
    final u = user!;
    final fp = Fingerprint.i;
    if (fp.username != u.username && !await fp.skipped(u.username) && await fp.available()) {
      offerFingerprint = true;
      notifyListeners();
    }
  }

  Future<void> loginWithFingerprint() async => _accept(await Fingerprint.i.signIn());

  Future<void> _accept(dynamic r) async {
    await Api.i.setToken(r['token'] as String);
    user = AppUser(Map<String, dynamic>.from(r['user']));
    autoPrompt = true;
    offerFingerprint = false;
    await loadMeta();
    notifyListeners();
  }

  Future<void> refreshUser() async {
    user = AppUser(Map<String, dynamic>.from(await Api.i.get('/auth/me')));
    notifyListeners();
  }

  Future<void> logout({bool local = false}) async {
    if (!local) {
      try {
        await Api.i.post('/auth/logout');
      } catch (_) {}
    }
    await Api.i.setToken(null);
    navKey.currentState?.popUntil((r) => r.isFirst);
    autoPrompt = local;
    offerFingerprint = false;
    user = null;
    notifyListeners();
  }
}
