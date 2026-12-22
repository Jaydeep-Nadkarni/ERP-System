import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import 'core/api.dart';
import 'core/auth.dart';
import 'core/fingerprint.dart';
import 'core/theme.dart';
import 'screens/login.dart';
import 'screens/shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Api.i.init();
  await Fingerprint.i.init();
  final settings = AppSettings();
  await settings.load();
  final auth = Auth();
  auth.restore();
  runApp(MultiProvider(
    providers: [
      ChangeNotifierProvider.value(value: settings),
      ChangeNotifierProvider.value(value: auth),
    ],
    child: const MangeshApp(),
  ));
}

class MangeshApp extends StatelessWidget {
  const MangeshApp({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppSettings>();
    final auth = context.watch<Auth>();
    final dark = s.mode == ThemeMode.dark || (s.mode == ThemeMode.system && MediaQuery.platformBrightnessOf(context) == Brightness.dark);
    SystemChrome.setSystemUIOverlayStyle(dark ? SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent) : SystemUiOverlayStyle.dark.copyWith(statusBarColor: Colors.transparent));
    return MaterialApp(
      title: 'Mangesh Alloys',
      navigatorKey: navKey,
      debugShowCheckedModeBanner: false,
      themeMode: s.mode,
      theme: buildTheme(s.palette, Brightness.light),
      darkTheme: buildTheme(s.palette, Brightness.dark),
      home: AnimatedSwitcher(
        duration: const Duration(milliseconds: 450),
        child: auth.restoring
            ? const _Splash(key: ValueKey('splash'))
            : auth.user == null
                ? const LoginScreen(key: ValueKey('login'))
                : const Shell(key: ValueKey('shell')),
      ),
    );
  }
}

class _Splash extends StatelessWidget {
  const _Splash({super.key});
  @override
  Widget build(BuildContext context) {
    final p = context.watch<AppSettings>().palette;
    return Scaffold(
      backgroundColor: p.sidebar,
      body: Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Image.asset('assets/images/logo-light.png', width: 240),
          const SizedBox(height: 28),
          SizedBox(width: 120, child: LinearProgressIndicator(minHeight: 3, color: p.accent, backgroundColor: Colors.white12, borderRadius: BorderRadius.circular(3))),
        ]),
      ),
    );
  }
}
