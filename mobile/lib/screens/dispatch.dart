import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/charts.dart';
import '../widgets/common.dart';

class DispatchScreen extends StatelessWidget {
  const DispatchScreen({super.key});
  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 2,
        child: Scaffold(
          appBar: AppBar(title: const Text('Dispatch'), bottom: const TabBar(tabs: [Tab(text: 'Register'), Tab(text: 'Analytics')])),
          body: TabBarView(children: [
            PagedList(
              path: '/dispatches',
              searchHint: 'Search dispatch, invoice, customer…',
              emptyTitle: 'No dispatches',
              itemBuilder: (ctx, r, reload) {
                final lines = (r['lines'] as List?) ?? [];
                final value = lines.fold<double>(0, (a, l) => a + d0(l['lineValue']));
                return Card(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(16),
                    onTap: () => _show(ctx, r),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          const Icon(Icons.local_shipping_rounded, size: 18, color: info),
                          const SizedBox(width: 6),
                          Text(r['dispatchNo'].toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                          const Spacer(),
                          r['status'] == 'REVERSED' ? const Pill('Reversed', color: bad) : StatusPill(r['deliveryStatus']),
                        ]),
                        const SizedBox(height: 6),
                        Text(r['customer']?['name']?.toString() ?? '', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                        Text('${date(r['dispatchDate'])}${r['invoiceNo'] != null ? ' · Invoice ${r['invoiceNo']}' : ''}${r['vehicleNo'] != null ? ' · ${r['vehicleNo']}' : ''}',
                            style: TextStyle(fontSize: 12, color: ctx.cs.onSurfaceVariant)),
                        const SizedBox(height: 8),
                        Row(children: [
                          Expanded(child: Text('${lines.length} item${lines.length == 1 ? '' : 's'} · ${num0(r['totalQty'])} pcs', style: const TextStyle(fontSize: 13))),
                          Text(kg(r['totalWeight'], 1), style: const TextStyle(fontWeight: FontWeight.w700)),
                          if (value > 0) Text('  ·  ${inr(value)}', style: const TextStyle(fontWeight: FontWeight.w700, color: good)),
                        ]),
                      ]),
                    ),
                  ),
                );
              },
            ),
            const _DispatchAnalytics(),
          ]),
        ),
      );

  void _show(BuildContext context, Map r) {
    showModalBottomSheet(
      context: context, isScrollControlled: true, useSafeArea: true,
      builder: (ctx) => DraggableScrollableSheet(
        expand: false, initialChildSize: 0.65, maxChildSize: 0.95,
        builder: (ctx, sc) => ListView(controller: sc, padding: const EdgeInsets.fromLTRB(20, 0, 20, 24), children: [
          Text(r['customer']?['name']?.toString() ?? '', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          Text('${r['dispatchNo']} · ${date(r['dispatchDate'])}', style: TextStyle(color: ctx.cs.onSurfaceVariant)),
          const SizedBox(height: 10),
          InfoRow('Invoice', r['invoiceNo']?.toString() ?? '—'),
          InfoRow('Challan', r['challanNo']?.toString() ?? '—'),
          InfoRow('Vehicle', r['vehicleNo']?.toString() ?? '—'),
          InfoRow('Transporter', r['transporter']?.toString() ?? '—'),
          InfoRow('Delivery status', titleCase(r['deliveryStatus'])),
          InfoRow('Total quantity', num0(r['totalQty'])),
          InfoRow('Total weight', kg(r['totalWeight'], 2), bold: true),
          const SizedBox(height: 12),
          const Text('Items', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
          for (final l in (r['lines'] as List? ?? []))
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(l['item']?['name']?.toString() ?? l['poLine']?['item']?['name']?.toString() ?? '—', style: const TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text('${num0(l['qty'])} pcs · ${kg(l['weight'], 1)}${l['poLine']?['po']?['poNumber'] != null ? ' · PO ${l['poLine']['po']['poNumber']}' : ''}'),
              trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                if (d0(l['lineValue']) > 0) Text(inr(l['lineValue']), style: const TextStyle(fontWeight: FontWeight.w700)),
                if (l['performance'] != null && l['performance'] != 'NO_COMMITMENT') StatusPill(l['performance']),
              ]),
            ),
        ]),
      ),
    );
  }
}

class _DispatchAnalytics extends StatefulWidget {
  const _DispatchAnalytics();
  @override
  State<_DispatchAnalytics> createState() => _DispatchAnalyticsState();
}

class _DispatchAnalyticsState extends State<_DispatchAnalytics> {
  String preset = 'thisMonth';
  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.only(top: 12, bottom: 32), children: [
        RangeChips(value: preset, onChanged: (v) => setState(() => preset = v)),
        AsyncView(
          reloadKey: preset,
          load: () => Api.i.get('/analytics/dispatch', {'preset': preset}),
          builder: (context, d, _) {
            final k = (d['kpis'] as Map?) ?? {};
            dynamic v(String key) => k[key] is Map ? k[key]['value'] : k[key];
            double? c(String key) => k[key] is Map ? toD(k[key]['changePct']) : null;
            final byCustomer = (d['byCustomer'] as List?) ?? [];
            final trend = (d['trend'] as List?) ?? [];
            return Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                KpiGrid(children: [
                  KpiCard(label: 'Dispatched', value: num0(v('weight')), unit: 'kg', change: c('weight'), accent: true, icon: Icons.local_shipping_rounded),
                  KpiCard(label: 'Castings', value: num0(v('qty')), change: c('qty'), icon: Icons.category_rounded),
                  KpiCard(label: 'Batches', value: num0(v('batches')), icon: Icons.inventory_rounded),
                  KpiCard(label: 'On time', value: pct(v('onTimePct')), icon: Icons.schedule_rounded, sub: 'avg delay ${num0(v('avgDelayDays'), 1)} d'),
                ]),
                const SizedBox(height: 14),
                if (trend.isNotEmpty) SectionCard(title: 'Trend', subtitle: 'kg', child: TrendChart(data: trend, unit: 'kg', series: const [Series('weight', 'Dispatched')])),
                const SizedBox(height: 14),
                SectionCard(title: 'By customer', child: BarList(data: byCustomer, label: (r) => (r['customer'] ?? r['label'] ?? '—').toString(), value: (r) => d0(r['weight']), unit: 'kg')),
              ]),
            );
          },
        ),
      ]);
}
