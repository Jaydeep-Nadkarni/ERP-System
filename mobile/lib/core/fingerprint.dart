import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';

/// Fingerprint sign-in. The server gives this phone a random secret; Android keeps it encrypted with a hardware key that
/// only opens after the fingerprint (or the phone's PIN). Adding a new fingerprint to the phone destroys that key, so
/// the password is needed once again. The fingerprint itself never leaves the phone.
class Fingerprint {
  Fingerprint._();
  static final Fingerprint i = Fingerprint._();

  static const _infoKey = 'erp.fingerprint'; // {username, fullName, credentialId, server} - nothing secret
  static const _skipKey = 'erp.fingerprint.skip';
  static const _secretKey = 'secret';
  static const _vault = FlutterSecureStorage(
    aOptions: AndroidOptions.biometric(
      enforceBiometrics: true,
      requireBiometricsPerOperation: true,
      requireBiometricConfirmation: false,
      storageNamespace: 'erp_fingerprint',
      biometricPromptTitle: 'Mangesh Alloys',
      biometricPromptSubtitle: 'Confirm it is you',
    ),
  );

  Map<String, dynamic>? _info;

  Future<void> init() async {
    final raw = (await SharedPreferences.getInstance()).getString(_infoKey);
    if (raw != null) _info = Map<String, dynamic>.from(jsonDecode(raw));
  }

  /// Set up on this phone for the current server.
  bool get enrolled => _info != null && _info!['server'] == Api.i.server;
  String? get username => enrolled ? _info!['username'] as String? : null;
  String get displayName => (_info?['fullName'] ?? _info?['username'] ?? '').toString();
  String? get credentialId => enrolled ? _info!['credentialId'] as String? : null;

  /// The phone has a fingerprint or screen lock set up. Shows no prompt.
  Future<bool> available() async {
    if (!Platform.isAndroid) return false;
    try {
      await _vault.containsKey(key: _secretKey);
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> skipped(String username) async => ((await SharedPreferences.getInstance()).getStringList(_skipKey) ?? const []).contains(username);
  Future<void> skip(String username) async {
    final p = await SharedPreferences.getInstance();
    await p.setStringList(_skipKey, {...?p.getStringList(_skipKey), username}.toList());
  }

  /// Turn on for the signed-in user. The password is only needed when the sign-in is not recent.
  Future<void> enrol(String username, String fullName, {String? password}) async {
    final r = Map<String, dynamic>.from(await Api.i.post('/auth/credentials/device', {'label': 'Phone app (Android)', 'password': ?password}));
    try {
      await _vault.write(key: _secretKey, value: r['secret'] as String);
    } catch (_) {
      try { await Api.i.delete('/auth/credentials/${r['id']}'); } catch (_) {}
      rethrow;
    }
    final old = _info;
    _info = {'username': username, 'fullName': fullName, 'credentialId': r['credentialId'], 'id': r['id'], 'server': Api.i.server};
    await (await SharedPreferences.getInstance()).setString(_infoKey, jsonEncode(_info));
    if (old != null && old['server'] == Api.i.server && old['username'] == username) {
      try { await Api.i.delete('/auth/credentials/${old['id']}'); } catch (_) {}
    }
  }

  /// Asks for the fingerprint and returns the same answer as a password login.
  Future<Map<String, dynamic>> signIn() async {
    final secret = await _vault.read(key: _secretKey);
    if (secret == null) {
      await forget();
      throw const FingerprintReset();
    }
    try {
      return Map<String, dynamic>.from(await Api.i.post('/auth/login/device', {'credentialId': credentialId, 'secret': secret}));
    } on DioException catch (e) {
      if (e.response?.statusCode == 401) await forget(); // password was reset or this phone was removed
      rethrow;
    }
  }

  /// Turn off: remove it on the server and on this phone.
  Future<void> disable() async {
    final id = _info?['id'];
    if (id != null) {
      try {
        await Api.i.delete('/auth/credentials/$id');
      } on DioException catch (e) {
        if (e.response?.statusCode != 404) rethrow; // already removed from another device
      }
    }
    await forget();
  }

  Future<void> forget() async {
    _info = null;
    await (await SharedPreferences.getInstance()).remove(_infoKey);
    try { await _vault.delete(key: _secretKey); } catch (_) {}
  }
}

class FingerprintReset implements Exception {
  const FingerprintReset();
}

/// Message for the user, or null when they simply closed the prompt.
String? fingerprintError(Object e) {
  if (e is FingerprintReset) return 'The fingerprints on this phone changed. Sign in with your password once.';
  if (e is PlatformException) {
    final m = e.message ?? '';
    final code = int.tryParse(RegExp(r'authentication error \[(\d+)\]').firstMatch(m)?.group(1) ?? '');
    if (const [3, 5, 10, 13].contains(code)) return null; // timeout / cancelled
    if (const [7, 9].contains(code)) return 'Too many tries. Unlock your phone with its PIN first, or use your password.';
    if (m.contains('BIOMETRIC_UNAVAILABLE')) return 'Set up a fingerprint or screen lock in the phone settings first.';
    return 'Fingerprint did not work. Use your password.';
  }
  return errorText(e);
}
