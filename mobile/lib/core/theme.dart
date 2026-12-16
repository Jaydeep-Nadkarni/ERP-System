import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The same six colour themes as the web app.
class Palette {
  final String id, name, note;
  final Color b50, b100, b200, b300, b400, b500, b600, b700, b800, b900, b950;
  final Color accent, accentSoft, sidebar, sidebarDark;
  final Color darkBg, darkSurface, darkCard;
  final List<Color> chart;
  const Palette({
    required this.id, required this.name, required this.note,
    required this.b50, required this.b100, required this.b200, required this.b300, required this.b400, required this.b500,
    required this.b600, required this.b700, required this.b800, required this.b900, required this.b950,
    required this.accent, required this.accentSoft, required this.sidebar, required this.sidebarDark,
    required this.darkBg, required this.darkSurface, required this.darkCard, required this.chart,
  });
  bool get cute => id == 'anjali';
}

const _chartDefault = [Color(0xFF6366F1), Color(0xFF14B8A6), Color(0xFFF59E0B), Color(0xFFEC4899), Color(0xFF0EA5E9), Color(0xFF84CC16), Color(0xFFF97316), Color(0xFF8B5CF6)];

const palettes = <Palette>[
  Palette(id: 'mangesh', name: 'Mangesh Olive', note: 'Company colours from the logo',
      b50: Color(0xFFF6F6EC), b100: Color(0xFFEBEBD3), b200: Color(0xFFD7D8A9), b300: Color(0xFFBBBD78), b400: Color(0xFF9A9C4C), b500: Color(0xFF7C7E35),
      b600: Color(0xFF62642A), b700: Color(0xFF4E5024), b800: Color(0xFF41421F), b900: Color(0xFF36371B), b950: Color(0xFF1D1E0D),
      accent: Color(0xFFB5C91F), accentSoft: Color(0xFFF1F8C4), sidebar: Color(0xFF2F301A), sidebarDark: Color(0xFF17180C),
      darkBg: Color(0xFF0E0F0A), darkSurface: Color(0xFF171812), darkCard: Color(0xFF25261D),
      chart: [Color(0xFF7C7E35), Color(0xFFB5C91F), Color(0xFF0EA5E9), Color(0xFFF59E0B), Color(0xFFEC4899), Color(0xFF14B8A6), Color(0xFF8B5CF6), Color(0xFFF97316)]),
  Palette(id: 'steel', name: 'Steel Blue', note: 'Cool industrial blue with orange accent',
      b50: Color(0xFFF1F5FB), b100: Color(0xFFE1E9F5), b200: Color(0xFFC3D3EA), b300: Color(0xFF96B2D8), b400: Color(0xFF628AC1), b500: Color(0xFF3F6AA8),
      b600: Color(0xFF2F548C), b700: Color(0xFF274472), b800: Color(0xFF1D3557), b900: Color(0xFF152640), b950: Color(0xFF0C1729),
      accent: Color(0xFFEA7A2E), accentSoft: Color(0xFFFFEAD4), sidebar: Color(0xFF152640), sidebarDark: Color(0xFF0A1424),
      darkBg: Color(0xFF0A0F1A), darkSurface: Color(0xFF111827), darkCard: Color(0xFF1E293B), chart: _chartDefault),
  Palette(id: 'forest', name: 'Forest Green', note: 'Deep green with amber accent',
      b50: Color(0xFFEFFAF5), b100: Color(0xFFD8F2E6), b200: Color(0xFFB3E4CF), b300: Color(0xFF80CFB1), b400: Color(0xFF4BB28E), b500: Color(0xFF2A9573),
      b600: Color(0xFF1D775C), b700: Color(0xFF195F4B), b800: Color(0xFF164C3D), b900: Color(0xFF133F33), b950: Color(0xFF09231D),
      accent: Color(0xFFE5B012), accentSoft: Color(0xFFFDF4C4), sidebar: Color(0xFF123A2F), sidebarDark: Color(0xFF08201A),
      darkBg: Color(0xFF0A100E), darkSurface: Color(0xFF111916), darkCard: Color(0xFF1D2824), chart: _chartDefault),
  Palette(id: 'graphite', name: 'Graphite', note: 'Neutral grey with red accent',
      b50: Color(0xFFF6F7F9), b100: Color(0xFFECEEF2), b200: Color(0xFFD5D9E2), b300: Color(0xFFB0B8C9), b400: Color(0xFF8592AB), b500: Color(0xFF667491),
      b600: Color(0xFF515D78), b700: Color(0xFF434C62), b800: Color(0xFF3A4153), b900: Color(0xFF2B303C), b950: Color(0xFF16191F),
      accent: Color(0xFFEC4659), accentSoft: Color(0xFFFFE1E3), sidebar: Color(0xFF22262F), sidebarDark: Color(0xFF111318),
      darkBg: Color(0xFF0C0D10), darkSurface: Color(0xFF141518), darkCard: Color(0xFF212328), chart: _chartDefault),
  Palette(id: 'copper', name: 'Copper', note: 'Warm copper with teal accent',
      b50: Color(0xFFFCF6F1), b100: Color(0xFFF7EADD), b200: Color(0xFFEED2BA), b300: Color(0xFFE2B38E), b400: Color(0xFFD48C5E), b500: Color(0xFFC26F3E),
      b600: Color(0xFFA45831), b700: Color(0xFF85452B), b800: Color(0xFF6B3A28), b900: Color(0xFF563123), b950: Color(0xFF2E1810),
      accent: Color(0xFF14B8A6), accentSoft: Color(0xFFCCFBF1), sidebar: Color(0xFF3F2419), sidebarDark: Color(0xFF1E110B),
      darkBg: Color(0xFF110D0B), darkSurface: Color(0xFF1A1512), darkCard: Color(0xFF28211D), chart: _chartDefault),
  Palette(id: 'anjali', name: 'Anjali Pink', note: 'Girly pink with lavender, cute stickers included',
      b50: Color(0xFFFFF0F6), b100: Color(0xFFFFE1EE), b200: Color(0xFFFFC4DE), b300: Color(0xFFFF97C4), b400: Color(0xFFFB67A7), b500: Color(0xFFF0438D),
      b600: Color(0xFFDC2777), b700: Color(0xFFB81C62), b800: Color(0xFF981A53), b900: Color(0xFF7E1948), b950: Color(0xFF4D0827),
      accent: Color(0xFFA855F7), accentSoft: Color(0xFFF3E8FF), sidebar: Color(0xFF7A1747), sidebarDark: Color(0xFF2A0C1C),
      darkBg: Color(0xFF150A10), darkSurface: Color(0xFF1F1018), darkCard: Color(0xFF301A26),
      chart: [Color(0xFFEC4899), Color(0xFFA855F7), Color(0xFFFB923C), Color(0xFF14B8A6), Color(0xFFF472B6), Color(0xFF6366F1), Color(0xFFFACC15), Color(0xFFE11D48)]),
];

class AppSettings extends ChangeNotifier {
  ThemeMode mode = ThemeMode.light;
  String paletteId = 'mangesh';
  bool stickers = true;
  bool haptics = true;

  Palette get palette => palettes.firstWhere((p) => p.id == paletteId, orElse: () => palettes.first);

  Future<void> load() async {
    final p = await SharedPreferences.getInstance();
    mode = ThemeMode.values.firstWhere((m) => m.name == p.getString('theme.mode'), orElse: () => ThemeMode.light);
    paletteId = p.getString('theme.palette') ?? 'mangesh';
    stickers = p.getBool('theme.stickers') ?? true;
    haptics = p.getBool('app.haptics') ?? true;
  }

  Future<void> _save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('theme.mode', mode.name);
    await p.setString('theme.palette', paletteId);
    await p.setBool('theme.stickers', stickers);
    await p.setBool('app.haptics', haptics);
  }

  void setMode(ThemeMode m) { mode = m; notifyListeners(); _save(); }
  void setPalette(String id) { paletteId = id; notifyListeners(); _save(); }
  void setStickers(bool v) { stickers = v; notifyListeners(); _save(); }
  void setHaptics(bool v) { haptics = v; notifyListeners(); _save(); }
}

ThemeData buildTheme(Palette p, Brightness b) {
  final dark = b == Brightness.dark;
  final scheme = ColorScheme.fromSeed(
    seedColor: p.b600,
    brightness: b,
    primary: dark ? p.b300 : p.b700,
    onPrimary: dark ? p.b950 : Colors.white,
    primaryContainer: dark ? p.b800 : p.b100,
    onPrimaryContainer: dark ? p.b100 : p.b900,
    secondary: p.accent,
    surface: dark ? p.darkSurface : (p.cute ? const Color(0xFFFFFBFD) : Colors.white),
    surfaceContainerLowest: dark ? p.darkBg : (p.cute ? const Color(0xFFFFF7FA) : const Color(0xFFF7F7F4)),
    surfaceContainerLow: dark ? p.darkSurface : (p.cute ? const Color(0xFFFFF7FA) : const Color(0xFFF8FAFC)),
    surfaceContainer: dark ? p.darkCard : (p.cute ? const Color(0xFFFDEEF4) : const Color(0xFFF1F5F9)),
    surfaceContainerHigh: dark ? p.darkCard : (p.cute ? const Color(0xFFF7DCE8) : const Color(0xFFE2E8F0)),
  );
  final radius = p.cute ? 22.0 : 16.0;
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: dark ? p.darkBg : (p.cute ? const Color(0xFFFFF7FA) : const Color(0xFFF5F6F1)),
    visualDensity: VisualDensity.standard,
    appBarTheme: AppBarTheme(
      backgroundColor: Colors.transparent, elevation: 0, scrolledUnderElevation: 0, centerTitle: false,
      foregroundColor: dark ? Colors.white : p.b950,
      titleTextStyle: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: dark ? Colors.white : p.b950, letterSpacing: -0.3),
    ),
    cardTheme: CardThemeData(
      elevation: 0, margin: EdgeInsets.zero,
      color: dark ? p.darkCard : Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius), side: BorderSide(color: dark ? Colors.white10 : (p.cute ? const Color(0xFFF7DCE8) : const Color(0xFFE7E8E0)))),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: dark ? p.darkCard : Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(p.cute ? 16 : 12), borderSide: BorderSide(color: dark ? Colors.white24 : const Color(0xFFD9DBD0))),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(p.cute ? 16 : 12), borderSide: BorderSide(color: dark ? Colors.white24 : const Color(0xFFD9DBD0))),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(p.cute ? 16 : 12), borderSide: BorderSide(color: dark ? p.b300 : p.b600, width: 2)),
    ),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(
      minimumSize: const Size(0, 48), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(p.cute ? 16 : 12)),
      textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15),
    )),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(
      minimumSize: const Size(0, 44), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(p.cute ? 16 : 12)),
    )),
    chipTheme: ChipThemeData(shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(30)), side: BorderSide.none),
    navigationBarTheme: NavigationBarThemeData(
      height: 68,
      backgroundColor: dark ? p.darkSurface : Colors.white,
      indicatorColor: dark ? p.b800 : p.b100,
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(fontSize: 11.5, fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500)),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: dark ? p.darkSurface : Colors.white, showDragHandle: true,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(radius + 6))),
    ),
    dividerTheme: DividerThemeData(color: dark ? Colors.white10 : const Color(0xFFEDEEE8), space: 1),
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
      TargetPlatform.iOS: FadeForwardsPageTransitionsBuilder(),
    }),
  );
}

/// Quick access to the palette and brand colours from any widget.
extension ThemeX on BuildContext {
  ThemeData get theme => Theme.of(this);
  ColorScheme get cs => Theme.of(this).colorScheme;
  bool get isDark => Theme.of(this).brightness == Brightness.dark;
  TextTheme get tt => Theme.of(this).textTheme;
}

const good = Color(0xFF059669);
const bad = Color(0xFFE11D48);
const warn = Color(0xFFD97706);
const info = Color(0xFF0284C7);
