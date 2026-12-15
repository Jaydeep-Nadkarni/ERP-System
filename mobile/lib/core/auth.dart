import 'package:flutter/foundation.dart';

import 'api.dart';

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
    } catch (_) {
      user = null;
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
    await Api.i.setToken(r['token'] as String);
    user = AppUser(Map<String, dynamic>.from(r['user']));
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
    user = null;
    notifyListeners();
  }
}
