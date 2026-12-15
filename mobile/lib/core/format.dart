import 'package:intl/intl.dart';

/// Numbers come from the API as numbers or decimal strings ("123.450").
double? toD(dynamic v) {
  if (v == null) return null;
  if (v is num) return v.toDouble();
  if (v is String) return double.tryParse(v.replaceAll(',', ''));
  return null;
}

double d0(dynamic v) => toD(v) ?? 0;

final _cache = <int, NumberFormat>{};
NumberFormat _nf(int dp) => _cache[dp] ??= NumberFormat.decimalPatternDigits(locale: 'en_IN', decimalDigits: dp);

String num0(dynamic v, [int dp = 0]) {
  final d = toD(v);
  if (d == null) return '—';
  var s = _nf(dp).format(d);
  if (dp > 0 && s.contains('.')) s = s.replaceFirst(RegExp(r'\.?0+$'), '');
  return s;
}

String kg(dynamic v, [int dp = 0]) => toD(v) == null ? '—' : '${num0(v, dp)} kg';
String inr(dynamic v, [int dp = 0]) => toD(v) == null ? '—' : '₹${num0(v, dp)}';
String pct(dynamic v, [int dp = 1]) => toD(v) == null ? '—' : '${toD(v)!.toStringAsFixed(dp)}%';

/// 1.2 L, 3.4 Cr (Indian units) for cards.
String compact(dynamic v, [String prefix = '']) {
  final n = toD(v);
  if (n == null) return '—';
  final a = n.abs();
  if (a >= 1e7) return '$prefix${(n / 1e7).toStringAsFixed(2)} Cr';
  if (a >= 1e5) return '$prefix${(n / 1e5).toStringAsFixed(2)} L';
  if (a >= 1e3) return '$prefix${(n / 1e3).toStringAsFixed(1)}k';
  return '$prefix${num0(n, 2)}';
}

DateTime? toDate(dynamic v) {
  if (v == null) return null;
  final s = v.toString();
  return DateTime.tryParse(s.length >= 10 && !s.contains('T') ? s.substring(0, 10) : s);
}

String date(dynamic v) {
  final d = toDate(v);
  return d == null ? '—' : DateFormat('dd MMM yyyy').format(d.isUtc && v.toString().contains('T00:00:00') ? DateTime(d.year, d.month, d.day) : d.toLocal());
}

String shortDate(dynamic v) {
  final d = toDate(v);
  return d == null ? '—' : DateFormat('dd MMM').format(d);
}

String dateTime(dynamic v) {
  final d = toDate(v);
  return d == null ? '—' : DateFormat('dd MMM, HH:mm').format(d.toLocal());
}

String ago(dynamic v) {
  final d = toDate(v);
  if (d == null) return '';
  final diff = DateTime.now().difference(d.toLocal());
  if (diff.inMinutes < 1) return 'just now';
  if (diff.inMinutes < 60) return '${diff.inMinutes} min ago';
  if (diff.inHours < 24) return '${diff.inHours} h ago';
  if (diff.inDays < 7) return '${diff.inDays} d ago';
  return date(v);
}

String iso(DateTime d) => DateFormat('yyyy-MM-dd').format(d);
String titleCase(String? s) => (s ?? '').toLowerCase().split(RegExp(r'[_\s]+')).where((w) => w.isNotEmpty).map((w) => w[0].toUpperCase() + w.substring(1)).join(' ');
