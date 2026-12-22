import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/auth.dart';
import '../core/fingerprint.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppSettings>();
    final auth = context.watch<Auth>();
    final u = auth.user!;
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 32), children: [
        SectionCard(
          title: 'Theme', icon: Icons.palette_outlined,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SegmentedButton<ThemeMode>(
              segments: const [
                ButtonSegment(value: ThemeMode.light, icon: Icon(Icons.light_mode_rounded), label: Text('Light')),
                ButtonSegment(value: ThemeMode.dark, icon: Icon(Icons.dark_mode_rounded), label: Text('Dark')),
                ButtonSegment(value: ThemeMode.system, icon: Icon(Icons.brightness_auto_rounded), label: Text('Auto')),
              ],
              selected: {s.mode},
              onSelectionChanged: (v) { tap(context); s.setMode(v.first); },
            ),
            const SizedBox(height: 14),
            GridView.count(
              crossAxisCount: 2, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10, crossAxisSpacing: 10, childAspectRatio: 1.7,
              children: [for (final p in palettes) _PaletteTile(p: p, selected: s.paletteId == p.id, onTap: () { tap(context); s.setPalette(p.id); })],
            ),
            if (s.palette.cute)
              SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Stickers'), subtitle: const Text('Cute stickers on screens'), value: s.stickers, onChanged: s.setStickers),
          ]),
        ),
        const SizedBox(height: 14),
        SectionCard(
          title: 'App', icon: Icons.phone_android_rounded,
          child: Column(children: [
            SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Vibration on tap'), value: s.haptics, onChanged: s.setHaptics),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.dns_outlined),
              title: const Text('Server'),
              subtitle: Text(Api.i.server),
              trailing: TextButton(
                child: const Text('Change'),
                onPressed: () async {
                  final ok = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
                        title: const Text('Change server?'),
                        content: const Text('You will be signed out. To set the new address, press and hold the logo on the sign-in screen.'),
                        actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Sign out'))],
                      ));
                  if (ok == true) {
                    await auth.logout();
                    if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst);
                  }
                },
              ),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.info_outline_rounded),
              title: const Text('Mangesh Alloys ERP'),
              subtitle: Text('Server version ${auth.meta['version'] ?? '—'}${auth.meta['demoData'] == true ? ' · demo data' : ''}'),
            ),
          ]),
        ),
        const SizedBox(height: 14),
        SectionCard(
          title: 'Account', icon: Icons.person_outline_rounded,
          child: Column(children: [
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: CircleAvatar(child: Text(u.initials)),
              title: Text(u.fullName, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text('${u.username} · ${u.roleName}${u.departmentName != null ? ' · ${u.departmentName}' : ''}'),
            ),
            const _FingerprintTile(),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.password_rounded),
              title: const Text('Change password'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ChangePasswordScreen())),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.logout_rounded, color: bad),
              title: const Text('Sign out', style: TextStyle(color: bad)),
              onTap: () async {
                await auth.logout();
                if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst);
              },
            ),
          ]),
        ),
      ]),
    );
  }
}

/// Settings switch: turn fingerprint sign-in on (password needed once) or off for this phone.
class _FingerprintTile extends StatefulWidget {
  const _FingerprintTile();
  @override
  State<_FingerprintTile> createState() => _FingerprintTileState();
}

class _FingerprintTileState extends State<_FingerprintTile> {
  bool busy = false;

  Future<void> change(bool on) async {
    final u = context.read<Auth>().user!;
    String? password;
    if (on) {
      password = await showDialog<String>(context: context, builder: (_) => const _PasswordDialog());
      if (password == null || !mounted) return;
    }
    setState(() => busy = true);
    try {
      if (on) {
        await Fingerprint.i.enrol(u.username, u.fullName, password: password);
      } else {
        await Fingerprint.i.disable();
      }
      if (mounted) toast(context, on ? 'Fingerprint sign-in is on' : 'Fingerprint sign-in is off');
    } catch (e) {
      final m = fingerprintError(e);
      if (mounted && m != null) toast(context, m, error: true);
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) => SwitchListTile(
        contentPadding: EdgeInsets.zero,
        secondary: const Icon(Icons.fingerprint_rounded),
        title: const Text('Fingerprint sign-in'),
        subtitle: const Text('Use your fingerprint instead of the password'),
        value: Fingerprint.i.username == context.watch<Auth>().user?.username,
        onChanged: busy ? null : change,
      );
}

class _PasswordDialog extends StatefulWidget {
  const _PasswordDialog();
  @override
  State<_PasswordDialog> createState() => _PasswordDialogState();
}

class _PasswordDialogState extends State<_PasswordDialog> {
  final ctl = TextEditingController();
  bool hide = true;
  @override
  void dispose() { ctl.dispose(); super.dispose(); }
  void done() { if (ctl.text.isNotEmpty) Navigator.pop(context, ctl.text); }
  @override
  Widget build(BuildContext context) => AlertDialog(
        title: const Text('Confirm your password'),
        content: TextField(
          controller: ctl, autofocus: true, obscureText: hide, onSubmitted: (_) => done(),
          decoration: InputDecoration(labelText: 'Password', prefixIcon: const Icon(Icons.lock_outline),
              suffixIcon: IconButton(tooltip: hide ? 'Show password' : 'Hide password', icon: Icon(hide ? Icons.visibility_outlined : Icons.visibility_off_outlined), onPressed: () => setState(() => hide = !hide))),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')), FilledButton(onPressed: done, child: const Text('Continue'))],
      );
}

class _PaletteTile extends StatelessWidget {
  final Palette p;
  final bool selected;
  final VoidCallback onTap;
  const _PaletteTile({required this.p, required this.selected, required this.onTap});
  @override
  Widget build(BuildContext context) => AnimatedContainer(
        duration: const Duration(milliseconds: 250),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: selected ? p.b600 : context.cs.outlineVariant.withValues(alpha: 0.5), width: selected ? 2.5 : 1),
          gradient: LinearGradient(colors: [p.sidebar, p.b600, p.accent], begin: Alignment.topLeft, end: Alignment.bottomRight),
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(p.name, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13))),
                  if (selected) const Icon(Icons.check_circle_rounded, color: Colors.white, size: 18),
                ]),
                const Spacer(),
                Row(children: [for (final c in p.chart.take(5)) Container(margin: const EdgeInsets.only(right: 3), width: 12, height: 12, decoration: BoxDecoration(color: c, shape: BoxShape.circle, border: Border.all(color: Colors.white54)))]),
              ]),
            ),
          ),
        ),
      );
}

class ChangePasswordScreen extends StatefulWidget {
  final bool forced;
  const ChangePasswordScreen({super.key, this.forced = false});
  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final cur = TextEditingController();
  final next = TextEditingController();
  final again = TextEditingController();
  bool busy = false, show = false;
  String? err;

  @override
  Widget build(BuildContext context) {
    final strong = next.text.length >= 8;
    final match = next.text.isNotEmpty && next.text == again.text;
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: !widget.forced,
        title: const Text('Change password'),
        actions: [if (widget.forced) TextButton(onPressed: () => context.read<Auth>().logout(), child: const Text('Sign out'))],
      ),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        if (widget.forced)
          Container(
            margin: const EdgeInsets.only(bottom: 16),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: warn.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(14)),
            child: const Text('Please set a new password before you continue.', style: TextStyle(fontWeight: FontWeight.w600)),
          ),
        TextField(controller: cur, obscureText: !show, autofillHints: const [AutofillHints.password], decoration: const InputDecoration(labelText: 'Current password', prefixIcon: Icon(Icons.lock_outline))),
        const SizedBox(height: 12),
        TextField(
          controller: next, obscureText: !show, autofillHints: const [AutofillHints.newPassword], onChanged: (_) => setState(() {}),
          decoration: InputDecoration(labelText: 'New password', prefixIcon: const Icon(Icons.lock_reset), helperText: 'At least 8 characters',
              suffixIcon: IconButton(icon: Icon(show ? Icons.visibility_off : Icons.visibility), onPressed: () => setState(() => show = !show))),
        ),
        const SizedBox(height: 12),
        TextField(controller: again, obscureText: !show, onChanged: (_) => setState(() {}), decoration: InputDecoration(labelText: 'Repeat new password', prefixIcon: const Icon(Icons.lock_reset),
            errorText: again.text.isNotEmpty && !match ? 'Does not match' : null)),
        if (err != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(err!, style: const TextStyle(color: bad, fontWeight: FontWeight.w600))),
        const SizedBox(height: 20),
        FilledButton(
          onPressed: !strong || !match || cur.text.isEmpty || busy ? null : () async {
            setState(() { busy = true; err = null; });
            try {
              await Api.i.post('/auth/change-password', {'currentPassword': cur.text, 'newPassword': next.text, 'keepCredentialId': ?Fingerprint.i.credentialId});
              if (!context.mounted) return;
              await context.read<Auth>().refreshUser();
              if (context.mounted) {
                toast(context, 'Password changed');
                if (!widget.forced) Navigator.pop(context);
              }
            } catch (e) {
              setState(() => err = errorText(e));
            }
            if (mounted) setState(() => busy = false);
          },
          child: busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Text('Change password'),
        ),
      ]),
    );
  }
}
