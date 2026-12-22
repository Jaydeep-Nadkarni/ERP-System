import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/auth.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/charts.dart';
import '../widgets/common.dart';
import 'shell.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});
  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  String preset = 'thisMonth';
  int refresh = 0;

  String greeting() {
    final h = DateTime.now().hour;
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<Auth>();
    final p = context.watch<AppSettings>().palette;
    final u = auth.user!;
    final mgmt = auth.can('analytics.view');
    return Scaffold(
      body: RefreshIndicator(
        onRefresh: () async => setState(() => refresh++),
        child: CustomScrollView(slivers: [
          SliverAppBar(
            expandedHeight: 170, pinned: true, stretch: true,
            backgroundColor: p.sidebar, foregroundColor: Colors.white,
            title: Image.asset('assets/images/logo-light.png', height: 34),
            actions: [
              IconButton(icon: const Icon(Icons.notifications_none_rounded), onPressed: () => openModule(context, modules.firstWhere((m) => m.id == 'notifications'))),
            ],
            flexibleSpace: FlexibleSpaceBar(
              background: Container(
                decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [p.sidebar, p.b700, p.b500])),
                child: Stack(children: [
                  Positioned(right: -30, top: -20, child: Opacity(opacity: 0.08, child: Image.asset('assets/images/logo-mark-light.png', width: 200))),
                  const Positioned(right: 20, bottom: 18, child: FloatingSticker('bunny', size: 64)),
                  const Positioned(right: 90, top: 70, child: FloatingSticker('sparkle', size: 22, delayMs: 500)),
                  Positioned(
                    left: 16, bottom: 18,
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${greeting()},', style: const TextStyle(color: Colors.white70, fontSize: 14)),
                      Text(u.fullName.split(' ').first, style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -0.5)),
                      Text('${u.roleName}${u.departmentName != null ? ' · ${u.departmentName}' : ''}', style: const TextStyle(color: Colors.white60, fontSize: 12)),
                    ]),
                  ),
                ]),
              ),
            ),
          ),
          if (mgmt) ...[
            SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.only(top: 12, bottom: 4), child: RangeChips(value: preset, onChanged: (v) => setState(() => preset = v)))),
            SliverToBoxAdapter(child: _Management(preset: preset, refresh: refresh)),
          ] else
            SliverToBoxAdapter(child: _DepartmentHome(refresh: refresh)),
        ]),
      ),
    );
  }
}

class _Management extends StatelessWidget {
  final String preset;
  final int refresh;
  const _Management({required this.preset, required this.refresh});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<Auth>();
    return AsyncView(
      reloadKey: '$preset$refresh',
      load: () => Api.i.get('/analytics/management', {'preset': preset}),
      builder: (context, d, reload) {
        final k = d['kpis'] as Map;
        double? ch(String key) => toD(k[key]?['changePct']);
        final tp = k['targetProgress'] as Map?;
        final ach = toD(k['targetAchievementPct']);
        return Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('${d['range']['label']} · vs previous ${d['range']['days']} days', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
            const SizedBox(height: 10),
            Appear(child: KpiGrid(children: [
              KpiCard(label: 'Production (good)', value: num0(k['productionWeight']['value']), unit: 'kg', change: ch('productionWeight'), icon: Icons.local_fire_department_rounded,
                  sub: '${num0(k['productionQty']['value'])} castings', accent: true, onTap: () => openModule(context, modules[0])),
              KpiCard(label: 'Dispatched', value: num0(k['dispatchWeight']['value']), unit: 'kg', change: ch('dispatchWeight'), icon: Icons.local_shipping_rounded,
                  sub: '${k['dispatchBatches']['value']} batches · on-time ${pct(k['onTimePct']['value'])}'),
              KpiCard(label: 'Rejection', value: pct(k['rejectionPct']['value'], 2), change: ch('rejectionPct'), goodWhen: 'down', icon: Icons.verified_rounded, sub: '${kg(k['rejectedWeight']['value'])} rejected'),
              KpiCard(label: 'Pending dispatch', value: num0(k['pendingDispatchQty']), unit: 'pcs', icon: Icons.inventory_rounded, sub: kg(k['pendingDispatchWeight'])),
              KpiCard(label: 'Open POs', value: '${k['openPOs']}', icon: Icons.receipt_long_rounded, sub: '${k['overduePOs']} overdue · ${k['overdueLines']} lines', tone: (k['overduePOs'] ?? 0) > 0 ? warn : null),
              KpiCard(label: 'Inventory value', value: compact(k['inventoryValue'], '₹'), icon: Icons.warehouse_rounded, sub: '${k['lowStockMaterials']} low · ${k['moderateStockMaterials']} moderate', tone: (k['lowStockMaterials'] ?? 0) > 0 ? bad : null),
            ])),
            const SizedBox(height: 14),
            Appear(index: 1, child: SectionCard(
              title: tp != null ? 'Monthly target · ${tp['label']}' : 'Monthly target', icon: Icons.flag_rounded,
              child: k['targetWeight'] == null
                  ? Text('No target set. Set it in Production → Targets.', style: TextStyle(color: context.cs.onSurfaceVariant))
                  : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                        Text(pct(ach), style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: ach != null && tp != null && ach < d0(tp['expectedPct']) * 0.9 ? warn : context.cs.primary)),
                        const SizedBox(width: 8),
                        Expanded(child: Padding(padding: const EdgeInsets.only(bottom: 6), child: Text('${num0(tp?['actual'])} of ${num0(k['targetWeight'])} kg', style: TextStyle(color: context.cs.onSurfaceVariant)))),
                      ]),
                      const SizedBox(height: 6),
                      ProgressBar(value: (ach ?? 0) / 100, marker: d0(tp?['expectedPct']) / 100, height: 10),
                      const SizedBox(height: 6),
                      Text('Marker = ${pct(tp?['expectedPct'], 0)} of the month gone', style: TextStyle(fontSize: 11.5, color: context.cs.onSurfaceVariant)),
                    ]),
            )),
            if (auth.can('finance.view')) ...[const SizedBox(height: 14), _Finance(preset: preset, refresh: '$refresh')],
            const SizedBox(height: 14),
            Appear(index: 2, child: SectionCard(
              title: 'Production vs dispatch', subtitle: 'kg per ${d['granularity']}', icon: Icons.show_chart_rounded,
              child: TrendChart(data: d['trend'] as List, unit: 'kg', series: const [Series('production', 'Produced (good)'), Series('dispatch', 'Dispatched')]),
            )),
            const SizedBox(height: 14),
            SectionCard(
              title: 'Departments', icon: Icons.apartment_rounded, padding: const EdgeInsets.only(bottom: 8),
              child: Column(children: [
                for (final dep in d['departments'] as List)
                  ListTile(
                    dense: true,
                    leading: Container(width: 10, height: 10, decoration: BoxDecoration(shape: BoxShape.circle, color: {'good': good, 'warn': warn, 'bad': bad}[dep['status']] ?? Colors.grey)),
                    title: Text(dep['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Text(dep['detail']?.toString() ?? '', maxLines: 1, overflow: TextOverflow.ellipsis),
                    trailing: Text(dep['metric']?.toString() ?? '', style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
              ]),
            ),
            const SizedBox(height: 14),
            SectionCard(
              title: 'Pending actions', icon: Icons.pending_actions_rounded, padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Wrap(spacing: 8, runSpacing: 8, children: [
                for (final e in {
                  'Production approvals': d['pendingActions']['productionApprovals'],
                  'POs awaiting closure': d['pendingActions']['posAwaitingClosure'],
                  'Stock adjustments': d['pendingActions']['stockAdjustments'],
                  'Stock verifications': d['pendingActions']['stockVerifications'],
                  'Purchase requests': d['pendingActions']['purchaseRequests'],
                  'Draft purchase orders': d['pendingActions']['draftPurchaseOrders'],
                }.entries)
                  Chip(
                    avatar: CircleAvatar(backgroundColor: (e.value ?? 0) > 0 ? warn : context.cs.surfaceContainerHigh, child: Text('${e.value ?? 0}', style: TextStyle(fontSize: 11, color: (e.value ?? 0) > 0 ? Colors.white : null))),
                    label: Text(e.key, style: const TextStyle(fontSize: 12)),
                    backgroundColor: context.cs.surfaceContainer,
                  ),
              ]),
            ),
            if ((d['lowStock'] as List).isNotEmpty) ...[
              const SizedBox(height: 14),
              SectionCard(
                title: 'Stock needing attention', icon: Icons.warning_amber_rounded,
                child: Column(children: [
                  for (final m in (d['lowStock'] as List).take(6))
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [Expanded(child: Text(m['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w600))), StatusPill(m['status'])]),
                        const SizedBox(height: 5),
                        ProgressBar(value: d0(m['bookQty']) / (d0(m['moderateLevel'] ?? m['minStock']) == 0 ? 1 : d0(m['moderateLevel'] ?? m['minStock'])), color: m['status'] == 'MODERATE' ? warn : bad, height: 6),
                        Text('${num0(m['bookQty'], 1)} / ${num0(m['minStock'])} ${m['uom']}', style: TextStyle(fontSize: 11, color: context.cs.onSurfaceVariant)),
                      ]),
                    ),
                ]),
              ),
            ],
            if ((d['overdue'] as List).isNotEmpty) ...[
              const SizedBox(height: 14),
              SectionCard(
                title: 'Most overdue PO lines', icon: Icons.timer_off_rounded, padding: const EdgeInsets.only(bottom: 6),
                child: Column(children: [
                  for (final r in (d['overdue'] as List).take(6))
                    ListTile(
                      dense: true,
                      title: Text('${r['itemName']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text('${r['customerName']} · ${r['poNumber']} · ${num0(r['pendingCustomerQty'])} pcs pending'),
                      trailing: Pill('${r['overdueDays']} d', color: bad),
                    ),
                ]),
              ),
            ],
            const SizedBox(height: 14),
            SectionCard(
              title: 'Recent activity', icon: Icons.history_rounded, padding: const EdgeInsets.only(bottom: 6),
              child: Column(children: [
                for (final a in (d['recentActivity'] as List).take(8))
                  ListTile(
                    dense: true,
                    leading: CircleAvatar(radius: 15, backgroundColor: context.cs.primaryContainer, child: Text(a['user'].toString().isNotEmpty ? a['user'].toString()[0] : '?', style: TextStyle(fontSize: 12, color: context.cs.onPrimaryContainer))),
                    title: Text('${a['user']} · ${titleCase(a['action'])}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                    subtitle: Text('${a['entity']}${a['entityId'] != null ? ' #${a['entityId']}' : ''} · ${ago(a['at'])}'),
                  ),
              ]),
            ),
          ]),
        );
      },
    );
  }
}

class _Finance extends StatelessWidget {
  final String preset;
  final String refresh;
  const _Finance({required this.preset, required this.refresh});
  @override
  Widget build(BuildContext context) => AsyncView(
        reloadKey: '$preset$refresh',
        loading: const Skeleton(height: 220),
        load: () => Api.i.get('/analytics/finance', {'preset': preset}),
        builder: (context, f, _) {
          final c = f['current'] as Map;
          final chg = f['change'] as Map;
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            KpiGrid(children: [
              KpiCard(label: 'Revenue', value: compact(c['revenue'], '₹'), change: toD(chg['revenue']), icon: Icons.trending_up_rounded, sub: '${c['bills']} bills · ₹${num0(c['revenuePerKg'], 1)}/kg', tone: good),
              KpiCard(label: 'Expenditure', value: compact(c['expenditure'], '₹'), change: toD(chg['expenditure']), goodWhen: 'down', icon: Icons.account_balance_wallet_rounded,
                  sub: 'Material ${compact(c['material'], '₹')} · Labour ${compact(c['labour'], '₹')}${c['labourEstimate'] == true ? ' (est.)' : ''}'),
              KpiCard(label: 'Margin', value: compact(c['margin'], '₹'), change: toD(chg['margin']), icon: Icons.currency_rupee_rounded, sub: c['marginPct'] == null ? 'before overheads' : '${pct(c['marginPct'])} of revenue · before overheads', tone: d0(c['margin']) < 0 ? bad : null),
              KpiCard(label: 'GST paid on purchases', value: compact(c['gstPaid'], '₹'), icon: Icons.receipt_rounded, sub: 'input credit, not an expense'),
            ]),
            const SizedBox(height: 14),
            SectionCard(
              title: 'Revenue vs expenditure', subtitle: '₹ per month · last 12 months', icon: Icons.bar_chart_rounded,
              child: TrendChart(data: f['trend'] as List, unit: '₹', xLabel: (x) => date(x).substring(3, 6),
                  series: const [Series('revenue', 'Revenue', bar: true, color: good), Series('expenditure', 'Expenditure', bar: true, color: bad)]),
            ),
            const SizedBox(height: 14),
            SectionCard(title: 'Where the money goes', icon: Icons.donut_large_rounded, child: Donut(data: f['split'] as List, label: (r) => r['name'].toString(), value: (r) => d0(r['value']))),
            const SizedBox(height: 14),
            SectionCard(title: 'Revenue by customer', icon: Icons.business_rounded, child: BarList(data: f['byCustomer'] as List, label: (r) => r['label'].toString(), value: (r) => d0(r['value']), unit: '₹')),
          ]);
        },
      );
}

/// Department users: alerts + their modules.
class _DepartmentHome extends StatelessWidget {
  final int refresh;
  const _DepartmentHome({required this.refresh});
  @override
  Widget build(BuildContext context) {
    final auth = context.watch<Auth>();
    final list = visibleModules(auth).where((m) => !['settings', 'notifications'].contains(m.id)).toList();
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const Text('Your workspace', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
        const SizedBox(height: 10),
        GridView.count(
          crossAxisCount: MediaQuery.of(context).size.width > 600 ? 4 : 2, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10, crossAxisSpacing: 10, childAspectRatio: 1.5,
          children: [
            for (final m in list)
              Card(child: InkWell(
                onTap: () => openModule(context, m), borderRadius: BorderRadius.circular(16),
                child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                  Icon(m.icon, color: m.color, size: 28),
                  Text(m.label, style: const TextStyle(fontWeight: FontWeight.w700)),
                ])),
              )),
          ],
        ),
        if (auth.can('alerts.view')) ...[
          const SizedBox(height: 16),
          AsyncView(
            reloadKey: refresh,
            load: () => Api.i.get('/alerts', {'pageSize': 8}),
            builder: (context, r, _) {
              final rows = (r['data'] as List?) ?? [];
              if (rows.isEmpty) return const SizedBox.shrink();
              return SectionCard(
                title: 'Open alerts for your department', icon: Icons.warning_amber_rounded, padding: const EdgeInsets.only(bottom: 6),
                child: Column(children: [
                  for (final a in rows)
                    ListTile(dense: true, leading: Pill(titleCase(a['severity']), color: statusColor(a['severity'])), title: Text(a['title'].toString()), subtitle: Text(ago(a['lastSeenAt']))),
                ]),
              );
            },
          ),
        ],
      ]),
    );
  }
}
