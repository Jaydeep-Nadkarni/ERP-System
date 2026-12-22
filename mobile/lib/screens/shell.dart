import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/auth.dart';
import '../core/fingerprint.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import 'ai.dart';
import 'compare.dart';
import 'dashboard.dart';
import 'dispatch.dart';
import 'hr.dart';
import 'inventory.dart';
import 'notifications.dart';
import 'production.dart';
import 'purchase_orders.dart';
import 'quality.dart';
import 'settings.dart';

/// Every module of the app. `perms` = any-of (same rule as the web sidebar).
class Module {
  final String id, label, blurb;
  final IconData icon;
  final List<String> perms;
  final Widget Function() page;
  final Color color;
  const Module(this.id, this.label, this.blurb, this.icon, this.perms, this.page, this.color);
}

final modules = <Module>[
  Module('production', 'Production', 'Heats, entries, targets', Icons.local_fire_department_rounded, ['production.view'], () => const ProductionScreen(), const Color(0xFFF97316)),
  Module('quality', 'Quality', 'Inspections & rejections', Icons.verified_rounded, ['quality.view'], () => const QualityScreen(), const Color(0xFF10B981)),
  Module('dispatch', 'Dispatch', 'Dispatch register', Icons.local_shipping_rounded, ['dispatch.view'], () => const DispatchScreen(), const Color(0xFF0EA5E9)),
  Module('inventory', 'Inventory', 'Stock & reorder', Icons.inventory_2_rounded, ['inventory.view'], () => const InventoryScreen(), const Color(0xFF8B5CF6)),
  Module('pos', 'Customer POs', 'Orders, pending, overdue', Icons.receipt_long_rounded, ['po.view'], () => const PurchaseOrdersScreen(), const Color(0xFF6366F1)),
  Module('hr', 'HR', 'Staff, muster, labour cost', Icons.groups_rounded, ['hr.view'], () => const HrScreen(), const Color(0xFFEC4899)),
  Module('compare', 'Compare periods', 'Any two months, years, dates', Icons.compare_arrows_rounded,
      ['analytics.view', 'production.view', 'quality.view', 'dispatch.view', 'purchase.view', 'finance.view'], () => const CompareScreen(), const Color(0xFF14B8A6)),
  Module('ai', 'AI Assistant', 'Ask about plant data', Icons.auto_awesome_rounded, [], () => const AiScreen(), const Color(0xFFA855F7)),
  Module('notifications', 'Notifications', 'Alerts for you', Icons.notifications_rounded, [], () => const NotificationsScreen(), const Color(0xFFEAB308)),
  Module('settings', 'Settings', 'Theme, fingerprint, password', Icons.tune_rounded, [], () => const SettingsScreen(), const Color(0xFF64748B)),
];

List<Module> visibleModules(Auth a) => modules.where((m) => a.canAny(m.perms) && !(m.id == 'ai' && !a.aiEnabled)).toList();

void openModule(BuildContext context, Module m) {
  tap(context);
  Navigator.of(context).push(MaterialPageRoute(builder: (_) => m.page()));
}

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int index = 0;
  int unread = 0;
  bool _offered = false;

  @override
  void initState() {
    super.initState();
    _unread();
  }

  /// Once, after the first password sign-in on this phone.
  Future<void> _offerFingerprint() async {
    final auth = context.read<Auth>();
    final u = auth.user!;
    auth.offerFingerprint = false;
    final yes = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(Icons.fingerprint_rounded, size: 64, color: c.cs.primary),
            const SizedBox(height: 12),
            const Text('Sign in with your fingerprint next time?', textAlign: TextAlign.center, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            Text('No password needed on this phone. Your fingerprint never leaves the phone, and you can turn this off in Settings.', textAlign: TextAlign.center, style: TextStyle(color: c.cs.onSurfaceVariant)),
            const SizedBox(height: 20),
            SizedBox(width: double.infinity, child: FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Turn on'))),
            const SizedBox(height: 6),
            SizedBox(width: double.infinity, child: TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Not now'))),
          ]),
        ),
      ),
    );
    if (yes == false) await Fingerprint.i.skip(u.username);
    if (yes != true) return;
    try {
      await Fingerprint.i.enrol(u.username, u.fullName);
      if (mounted) toast(context, 'Fingerprint sign-in is on');
    } catch (e) {
      final m = fingerprintError(e);
      if (mounted) toast(context, m ?? 'Not turned on. You can do it later in Settings.', error: m != null);
    }
  }

  Future<void> _unread() async {
    try {
      final r = await Api.i.get('/notifications', {'pageSize': 1, 'unread': 'true'});
      if (mounted) setState(() => unread = (r['unread'] as int?) ?? 0);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<Auth>();
    if (auth.user!.mustChangePassword) return const ChangePasswordScreen(forced: true);
    if (auth.offerFingerprint && !_offered) {
      _offered = true;
      WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) _offerFingerprint(); });
    }
    final tabs = <(String, IconData, IconData, Widget)>[
      ('Home', Icons.space_dashboard_outlined, Icons.space_dashboard_rounded, const DashboardScreen()),
      if (auth.can('production.view')) ('Production', Icons.local_fire_department_outlined, Icons.local_fire_department_rounded, const ProductionScreen(root: true)),
      if (auth.can('quality.view')) ('Quality', Icons.verified_outlined, Icons.verified_rounded, const QualityScreen(root: true)),
      if (auth.aiEnabled) ('Ask AI', Icons.auto_awesome_outlined, Icons.auto_awesome_rounded, const AiScreen(root: true)),
      ('More', Icons.apps_outlined, Icons.apps_rounded, MoreScreen(unread: unread, onSeen: _unread)),
    ];
    if (index >= tabs.length) index = 0;
    return Scaffold(
      body: IndexedStack(index: index, children: [for (final t in tabs) t.$4]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (i) { tap(context); setState(() => index = i); if (tabs[i].$1 == 'More') _unread(); },
        destinations: [
          for (final t in tabs)
            NavigationDestination(
              icon: t.$1 == 'More' && unread > 0 ? Badge.count(count: unread, child: Icon(t.$2)) : Icon(t.$2),
              selectedIcon: Icon(t.$3),
              label: t.$1,
            ),
        ],
      ),
    );
  }
}

/// All modules as colourful tiles + the user card.
class MoreScreen extends StatelessWidget {
  final int unread;
  final VoidCallback onSeen;
  const MoreScreen({super.key, required this.unread, required this.onSeen});
  @override
  Widget build(BuildContext context) {
    final auth = context.watch<Auth>();
    final p = context.watch<AppSettings>().palette;
    final u = auth.user!;
    final list = visibleModules(auth);
    return Scaffold(
      body: CustomScrollView(slivers: [
        SliverAppBar.large(title: const Text('Everything'), actions: [const Sticker('crown', size: 34), const SizedBox(width: 12)]),
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            child: Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(gradient: LinearGradient(colors: [p.sidebar, p.b600]), borderRadius: BorderRadius.circular(p.cute ? 24 : 18)),
              child: Row(children: [
                CircleAvatar(radius: 26, backgroundColor: p.accent, child: Text(u.initials, style: TextStyle(color: p.b950, fontWeight: FontWeight.w800))),
                const SizedBox(width: 14),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(u.fullName, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
                  Text('${u.roleName}${u.departmentName != null ? ' · ${u.departmentName}' : ''}', style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
                ])),
                IconButton(
                  tooltip: 'Sign out', icon: const Icon(Icons.logout_rounded, color: Colors.white),
                  onPressed: () async {
                    final ok = await showDialog<bool>(context: context, builder: (c) => AlertDialog(title: const Text('Sign out?'), actions: [
                      TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
                      FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Sign out')),
                    ]));
                    if (ok == true && context.mounted) context.read<Auth>().logout();
                  },
                ),
              ]),
            ),
          ),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
          sliver: SliverGrid.builder(
            gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 200, mainAxisSpacing: 12, crossAxisSpacing: 12, childAspectRatio: 1.12),
            itemCount: list.length,
            itemBuilder: (_, i) {
              final m = list[i];
              return Appear(
                index: i,
                child: Card(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(p.cute ? 22 : 16),
                    onTap: () async { openModule(context, m); if (m.id == 'notifications') onSeen(); },
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(color: m.color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(14)),
                            child: Icon(m.icon, color: m.color, size: 24),
                          ),
                          const Spacer(),
                          if (m.id == 'notifications' && unread > 0) Badge.count(count: unread),
                        ]),
                        const Spacer(),
                        Text(m.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                        const SizedBox(height: 2),
                        Text(m.blurb, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: context.cs.onSurfaceVariant)),
                      ]),
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ]),
    );
  }
}
