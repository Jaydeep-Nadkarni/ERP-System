import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/charts.dart';
import '../widgets/common.dart';

class InventoryScreen extends StatelessWidget {
  const InventoryScreen({super.key});
  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 2,
        child: Scaffold(
          appBar: AppBar(title: const Text('Inventory'), bottom: const TabBar(tabs: [Tab(text: 'Stock'), Tab(text: 'Analytics')])),
          body: const TabBarView(children: [_Stock(), _InventoryAnalytics()]),
        ),
      );
}

class _Stock extends StatefulWidget {
  const _Stock();
  @override
  State<_Stock> createState() => _StockState();
}

class _StockState extends State<_Stock> {
  String q = '';
  String? status;
  int k = 0;
  @override
  Widget build(BuildContext context) => AsyncView(
        reloadKey: k,
        load: () => Api.i.get('/inventory/stock'),
        builder: (context, d, reload) {
          final all = (d['rows'] as List).cast<Map>();
          final rows = all.where((r) => (status == null || r['status'] == status) && (q.isEmpty || '${r['name']} ${r['code']}'.toLowerCase().contains(q.toLowerCase()))).toList();
          final count = <String, int>{};
          for (final r in all) { count[r['status'].toString()] = (count[r['status'].toString()] ?? 0) + 1; }
          final value = rows.fold<double>(0, (a, r) => a + d0(r['value']));
          return RefreshIndicator(
            onRefresh: reload,
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 10, 16, 32), children: [
              TextField(decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search material…', isDense: true), onChanged: (v) => setState(() => q = v)),
              const SizedBox(height: 8),
              SizedBox(
                height: 40,
                child: ListView(scrollDirection: Axis.horizontal, children: [
                  for (final s in [null, 'LOW', 'MODERATE', 'OK', 'NOT_SET'])
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        showCheckmark: false, selected: status == s,
                        label: Text(s == null ? 'All ${all.length}' : '${titleCase(s)} ${count[s] ?? 0}'),
                        onSelected: (_) => setState(() => status = s),
                      ),
                    ),
                ]),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Text('${rows.length} materials · value ${inr(value)} · as on ${date(d['asOf'])}', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
              ),
              for (var i = 0; i < rows.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _MaterialCard(r: rows[i]),
                ),
              if (rows.isEmpty) const EmptyView(title: 'No materials match'),
            ]),
          );
        },
      );
}

class _MaterialCard extends StatelessWidget {
  final Map r;
  const _MaterialCard({required this.r});
  @override
  Widget build(BuildContext context) {
    final min = d0(r['moderateLevel'] ?? r['minStock']);
    final st = r['status']?.toString();
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => _ledger(context),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(r['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15))),
              StatusPill(st),
            ]),
            Text('${r['code']} · ${titleCase(r['category'])} · ${titleCase(r['movement'])} moving', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
            const SizedBox(height: 10),
            Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text(num0(r['bookQty'], 2), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
              Text(' ${r['uom']}', style: TextStyle(color: context.cs.onSurfaceVariant)),
              const Spacer(),
              if (r['value'] != null) Text(inr(r['value']), style: const TextStyle(fontWeight: FontWeight.w700)),
            ]),
            if (min > 0) ...[
              const SizedBox(height: 6),
              ProgressBar(value: d0(r['bookQty']) / min, color: statusColor(st), height: 6),
              const SizedBox(height: 3),
              Text('Min ${num0(r['minStock'])}${r['suggestedReorder'] != null ? ' · reorder ${num0(r['suggestedReorder'])}' : ''}${r['coverageDays'] != null ? ' · ${num0(r['coverageDays'])} days cover' : ''}',
                  style: TextStyle(fontSize: 11.5, color: context.cs.onSurfaceVariant)),
            ],
          ]),
        ),
      ),
    );
  }

  void _ledger(BuildContext context) {
    showModalBottomSheet(
      context: context, isScrollControlled: true, useSafeArea: true,
      builder: (ctx) => DraggableScrollableSheet(
        expand: false, initialChildSize: 0.75, maxChildSize: 0.95,
        builder: (ctx, sc) => AsyncView(
          load: () => Api.i.get('/inventory/ledger/${r['id']}'),
          builder: (ctx, d, _) {
            final rows = ((d['rows'] as List?) ?? []).reversed.toList();
            return ListView(controller: sc, padding: const EdgeInsets.fromLTRB(20, 0, 20, 24), children: [
              Text(r['name'].toString(), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              const SizedBox(height: 8),
              InfoRow('Book stock', '${num0(r['bookQty'], 2)} ${r['uom']}', bold: true),
              InfoRow('Average rate', inr(r['avgRate'], 2)),
              InfoRow('Latest rate', inr(r['latestRate'], 2)),
              InfoRow('Daily consumption', num0(r['avgDailyConsumption'], 2)),
              InfoRow('Last inward', date(r['lastInwardDate'])),
              InfoRow('Last consumption', date(r['lastConsumptionDate'])),
              const SizedBox(height: 12),
              const Text('Ledger (latest first)', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
              for (final t in rows.take(60))
                ListTile(
                  contentPadding: EdgeInsets.zero, dense: true,
                  leading: Icon(d0(t['qty']) >= 0 ? Icons.south_west_rounded : Icons.north_east_rounded, color: d0(t['qty']) >= 0 ? good : bad),
                  title: Text('${titleCase(t['type'])}${t['heatNo'] != null ? ' · ${t['heatNo']}' : ''}', style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text(date(t['txnDate'])),
                  trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Text('${d0(t['qty']) >= 0 ? '+' : ''}${num0(t['qty'], 2)}', style: TextStyle(fontWeight: FontWeight.w800, color: d0(t['qty']) >= 0 ? good : bad)),
                    Text('bal ${num0(t['balance'], 2)}', style: const TextStyle(fontSize: 11)),
                  ]),
                ),
              if (rows.isEmpty) const EmptyView(title: 'No transactions'),
            ]);
          },
        ),
      ),
    );
  }
}

class _InventoryAnalytics extends StatelessWidget {
  const _InventoryAnalytics();
  @override
  Widget build(BuildContext context) => AsyncView(
        load: () => Api.i.get('/analytics/inventory'),
        builder: (context, d, reload) {
          final k = d['kpis'] as Map;
          return RefreshIndicator(
            onRefresh: reload,
            child: ListView(padding: const EdgeInsets.all(16), children: [
              KpiGrid(children: [
                KpiCard(label: 'Stock value', value: compact(k['totalValue'], '₹'), accent: true, icon: Icons.warehouse_rounded, sub: '${k['unvalued']} without a rate'),
                KpiCard(label: 'Low stock', value: '${k['low']}', icon: Icons.warning_amber_rounded, tone: (k['low'] ?? 0) > 0 ? bad : null, sub: '${k['outOfStock']} out of stock'),
                KpiCard(label: 'Kg in stock', value: num0(k['kgInStock']), unit: 'kg', icon: Icons.scale_rounded),
                KpiCard(label: 'Consumed', value: num0(k['consumptionQty']), icon: Icons.local_fire_department_rounded, sub: 'this month'),
              ]),
              const SizedBox(height: 14),
              SectionCard(title: 'Inward vs consumption', child: TrendChart(data: d['movement'] as List, series: const [Series('inward', 'Inward', bar: true, color: good), Series('consumption', 'Consumption', bar: true, color: warn)])),
              const SizedBox(height: 14),
              SectionCard(title: 'Top consumption', child: BarList(data: d['topConsumption'] as List, label: (r) => r['material'].toString(), value: (r) => d0(r['qty']))),
              const SizedBox(height: 14),
              SectionCard(title: 'Stock age', subtitle: 'kg by days since receipt', child: Donut(data: d['aging']['buckets'] as List, label: (r) => '${r['bucket']} d', value: (r) => d0(r['qty']))),
              const SizedBox(height: 32),
            ]),
          );
        },
      );
}
