import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/auth.dart';
import '../core/fingerprint.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with SingleTickerProviderStateMixin {
  final user = TextEditingController();
  final pass = TextEditingController();
  bool busy = false, scanning = false, hide = true;
  String? error;
  late final AnimationController glow = AnimationController(vsync: this, duration: const Duration(seconds: 6))..repeat(reverse: true);

  @override
  void dispose() { glow.dispose(); user.dispose(); pass.dispose(); super.dispose(); }

  Future<void> submit() async {
    if (user.text.trim().isEmpty || pass.text.isEmpty) { setState(() => error = 'Enter your username and password'); return; }
    FocusScope.of(context).unfocus();
    setState(() { busy = true; error = null; });
    try {
      await context.read<Auth>().login(user.text, pass.text);
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  void initState() {
    super.initState();
    if (Fingerprint.i.enrolled && context.read<Auth>().autoPrompt) {
      WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) scan(); });
    }
  }

  Future<void> scan() async {
    if (scanning || busy) return;
    FocusScope.of(context).unfocus();
    setState(() { scanning = true; error = null; });
    try {
      await context.read<Auth>().loginWithFingerprint();
    } catch (e) {
      if (mounted) setState(() => error = fingerprintError(e));
    }
    if (mounted) setState(() => scanning = false);
  }

  /// Hidden: press and hold the logo (only needed when the ERP moves to another address).
  Future<void> serverDialog() async {
    final ctl = TextEditingController(text: Api.i.server);
    bool? ok;
    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(builder: (ctx, set) => AlertDialog(
            title: const Text('Server address'),
            content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              TextField(controller: ctl, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'ERP server', hintText: 'https://erp.example.com')),
              const SizedBox(height: 10),
              Text('Only change this if your administrator gave you a new address.',
                  style: TextStyle(fontSize: 12, color: ctx.cs.onSurfaceVariant)),
              if (ok != null) ...[
                const SizedBox(height: 10),
                Row(children: [Icon(ok! ? Icons.check_circle : Icons.error, color: ok! ? good : bad, size: 18), const SizedBox(width: 6), Text(ok! ? 'Server reachable' : 'Cannot reach the server')]),
              ],
            ]),
            actions: [
              TextButton(onPressed: () async { await Api.i.setServer(ctl.text); final r = await Api.i.ping(); set(() => ok = r); }, child: const Text('Test')),
              FilledButton(onPressed: () async { await Api.i.setServer(ctl.text); if (ctx.mounted) Navigator.pop(ctx); setState(() {}); }, child: const Text('Save')),
            ],
          )),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.watch<AppSettings>().palette;
    final cute = p.cute && context.watch<AppSettings>().stickers;
    return Scaffold(
      backgroundColor: p.sidebar,
      body: Stack(children: [
        // animated glowing blobs
        AnimatedBuilder(
          animation: glow,
          builder: (_, _) => Stack(children: [
            Positioned(top: -120 + 40 * glow.value, right: -80, child: _blob(p.accent.withValues(alpha: 0.35), 300)),
            Positioned(bottom: -140 + 30 * glow.value, left: -100, child: _blob(p.b500.withValues(alpha: 0.45), 340)),
          ]),
        ),
        if (cute) ...[
          const Positioned(top: 70, left: 24, child: FloatingSticker('cloud', size: 70)),
          const Positioned(top: 120, right: 30, child: FloatingSticker('heart', size: 36, rotate: 12, delayMs: 600)),
          const Positioned(bottom: 40, right: 24, child: FloatingSticker('bunny', size: 80, delayMs: 300)),
        ],
        SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Column(children: [
                  GestureDetector(onLongPress: serverDialog, child: Hero(tag: 'logo', child: Image.asset('assets/images/logo-light.png', width: 230))),
                  const SizedBox(height: 6),
                  Text('Manufacturing ERP', style: TextStyle(color: Colors.white.withValues(alpha: 0.7), letterSpacing: 2, fontSize: 12, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 28),
                  Appear(
                    child: Card(
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: AutofillGroup(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                            const Text('Sign in', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                            Text('Use your ERP username and password', style: TextStyle(color: context.cs.onSurfaceVariant, fontSize: 13)),
                            const SizedBox(height: 18),
                            if (Fingerprint.i.enrolled) ...[
                              OutlinedButton(
                                onPressed: busy || scanning ? null : scan,
                                style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
                                child: Row(children: [
                                  Icon(Icons.fingerprint_rounded, size: 38, color: context.cs.primary),
                                  const SizedBox(width: 12),
                                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                    Text(scanning ? 'Checking…' : 'Sign in with fingerprint', style: const TextStyle(fontWeight: FontWeight.w700)),
                                    Text(Fingerprint.i.displayName, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
                                  ])),
                                ]),
                              ),
                              Padding(
                                padding: const EdgeInsets.symmetric(vertical: 14),
                                child: Row(children: [
                                  const Expanded(child: Divider()),
                                  Padding(padding: const EdgeInsets.symmetric(horizontal: 10), child: Text('or use your password', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant))),
                                  const Expanded(child: Divider()),
                                ]),
                              ),
                            ],
                            TextField(controller: user, autofillHints: const [AutofillHints.username], textInputAction: TextInputAction.next,
                                decoration: const InputDecoration(labelText: 'Username', prefixIcon: Icon(Icons.person_outline))),
                            const SizedBox(height: 12),
                            TextField(controller: pass, obscureText: hide, autofillHints: const [AutofillHints.password], onSubmitted: (_) => submit(),
                                decoration: InputDecoration(labelText: 'Password', prefixIcon: const Icon(Icons.lock_outline),
                                    suffixIcon: IconButton(tooltip: hide ? 'Show password' : 'Hide password', icon: Icon(hide ? Icons.visibility_outlined : Icons.visibility_off_outlined), onPressed: () => setState(() => hide = !hide)))),
                            AnimatedSize(
                              duration: const Duration(milliseconds: 250),
                              child: error == null ? const SizedBox(height: 0) : Padding(
                                padding: const EdgeInsets.only(top: 12),
                                child: Container(
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(color: bad.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(10)),
                                  child: Row(children: [const Icon(Icons.error_outline, color: bad, size: 18), const SizedBox(width: 8), Expanded(child: Text(error!, style: const TextStyle(color: bad, fontSize: 13)))]),
                                ),
                              ),
                            ),
                            const SizedBox(height: 18),
                            FilledButton(
                              onPressed: busy || scanning ? null : submit,
                              child: busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : const Text('Sign in'),
                            ),
                          ]),
                        ),
                      ),
                    ),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ]),
    );
  }

  Widget _blob(Color c, double s) => Container(width: s, height: s, decoration: BoxDecoration(shape: BoxShape.circle, gradient: RadialGradient(colors: [c, c.withValues(alpha: 0)])));
}
