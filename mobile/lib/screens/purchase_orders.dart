import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

class PurchaseOrdersScreen extends StatefulWidget {
  const PurchaseOrdersScreen({super.key});
  @override
  State<PurchaseOrdersScreen> createState() => _PurchaseOrdersScreenState();
}

class _PurchaseOrdersScreenState extends State<PurchaseOrdersScreen> {
  String q = '';
  String filter = 'open';
  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Customer POs')),
        body: AsyncView(
          load: () => Api.i.get('/customer-pos'),
          builder: (context, d, reload) {
            final all = (d as List).cast<Map>();
            bool match(Map r) => switch (filter) {
                  'open' => !['CLOSED', 'CANCELLED'].contains(r['status']) && r['state'] != 'CLOSED',
                  'overdue' => d0(r['maxOverdue']) > 0 && d0(r['pendingCustomerQty']) > 0,
                  'closure' => r['awaitingClosure'] == true,
                  _ => true,
                };
            final rows = all.where((r) => match(r) && (q.isEmpty || '${r['poNumber']} ${r['customerName']}'.toLowerCase().contains(q.toLowerCase()))).toList();
            return RefreshIndicator(
              onRefresh: reload,
              child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 32), children: [
                TextField(decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search PO number or customer…', isDense: true), onChanged: (v) => setState(() => q = v)),
                const SizedBox(height: 8),
                Wrap(spacing: 6, children: [
                  for (final f in [('open', 'Open'), ('overdue', 'Overdue'), ('closure', 'Awaiting closure'), ('all', 'All')])
                    ChoiceChip(showCheckmark: false, label: Text(f.$2), selected: filter == f.$1, onSelected: (_) => setState(() => filter = f.$1)),
                ]),
                Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text('${rows.length} POs', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant))),
                for (final r in rows)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: InkWell(
                        borderRadius: BorderRadius.circular(16),
                        onTap: () => _lines(context, r),
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Row(children: [
                              Expanded(child: Text(r['poNumber'].toString(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15))),
                              if (d0(r['maxOverdue']) > 0 && d0(r['pendingCustomerQty']) > 0) Pill('${r['maxOverdue']} d overdue', color: bad) else StatusPill(r['status']),
                            ]),
                            Text('${r['customerName']} · ${date(r['poDate'])} · ${r['lines']} lines', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
                            const SizedBox(height: 10),
                            _pctBar(context, 'Production', r['producedQty'], r['orderQty'], const Color(0xFF7C3AED)),
                            const SizedBox(height: 6),
                            _pctBar(context, 'Dispatch', r['dispatchedQty'], r['orderQty'], good),
                            const SizedBox(height: 4),
                            Row(children: [
                              Expanded(child: Text('Made ${num0(r['producedQty'])} · Sent ${num0(r['dispatchedQty'])} of ${num0(r['orderQty'])}', style: const TextStyle(fontSize: 12))),
                              Text('To make ${num0(r['pendingProductionQty'])}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: warn)),
                            ]),
                          ]),
                        ),
                      ),
                    ),
                  ),
                if (rows.isEmpty) const EmptyView(title: 'No POs match'),
              ]),
            );
          },
        ),
      );

  void _lines(BuildContext context, Map po) {
    showModalBottomSheet(
      context: context, isScrollControlled: true, useSafeArea: true,
      builder: (ctx) => DraggableScrollableSheet(
        expand: false, initialChildSize: 0.7, maxChildSize: 0.95,
        builder: (ctx, sc) => AsyncView(
          load: () => Api.i.get('/customer-pos/${po['id']}'),
          builder: (ctx, d, _) {
            final lines = (d['lines'] as List?) ?? [];
            return ListView(controller: sc, padding: const EdgeInsets.fromLTRB(20, 0, 20, 24), children: [
              Text(po['poNumber'].toString(), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              Text('${po['customerName']} · ${date(po['poDate'])}', style: TextStyle(color: ctx.cs.onSurfaceVariant)),
              const SizedBox(height: 10),
              InfoRow('Ordered', num0(po['orderQty'])),
              InfoRow('Produced', '${num0(po['producedQty'])}  (${_pct(po['producedQty'], po['orderQty'])})'),
              _pctBar(ctx, 'Production', po['producedQty'], po['orderQty'], const Color(0xFF7C3AED)),
              InfoRow('Dispatched', '${num0(po['dispatchedQty'])}  (${_pct(po['dispatchedQty'], po['orderQty'])})'),
              _pctBar(ctx, 'Dispatch', po['dispatchedQty'], po['orderQty'], good),
              InfoRow('Pending to dispatch', num0(po['pendingCustomerQty']), bold: true),
              InfoRow('Pending to produce', num0(po['pendingProductionQty'])),
              InfoRow('Earliest committed', date(po['earliestCommitted'])),
              const SizedBox(height: 12),
              const Text('Lines', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
              for (final l0 in lines)
                for (final l in [{...(l0 as Map), ...((l0['progress'] as Map?) ?? {}), 'itemName': l0['item']?['name']}])
                Card(
                  margin: const EdgeInsets.only(top: 8),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text((l['itemName'] ?? l['item']?['name'] ?? '—').toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                      Text('Committed ${date(l['committedDate'])} · ${titleCase(l['status']?.toString())}', style: TextStyle(fontSize: 12, color: ctx.cs.onSurfaceVariant)),
                      const SizedBox(height: 6),
                      Wrap(spacing: 12, children: [
                        Text('Order ${num0(l['orderQty'])}'),
                        Text('Made ${num0(l['producedQty'])}'),
                        Text('Sent ${num0(l['dispatchedQty'])}'),
                        Text('Pending ${num0(l['pendingCustomerQty'])}', style: const TextStyle(fontWeight: FontWeight.w700, color: warn)),
                      ]),
                      const SizedBox(height: 6),
                      _pctBar(ctx, 'Production', l['producedQty'], l['orderQty'], const Color(0xFF7C3AED)),
                      const SizedBox(height: 4),
                      _pctBar(ctx, 'Dispatch', l['dispatchedQty'], l['orderQty'], good),
                    ]),
                  ),
                ),
            ]);
          },
        ),
      ),
    );
  }
}

String _pct(dynamic a, dynamic b) => d0(b) == 0 ? '—' : '${(d0(a) / d0(b) * 100).toStringAsFixed(0)}%';

/// "Production 64%" / "Dispatch 40%" bar against the PO quantity.
Widget _pctBar(BuildContext context, String label, dynamic done, dynamic of, Color color) => Row(children: [
      SizedBox(width: 74, child: Text(label, style: TextStyle(fontSize: 11.5, color: context.cs.onSurfaceVariant))),
      Expanded(child: ProgressBar(value: d0(of) == 0 ? 0 : d0(done) / d0(of), color: color, height: 7)),
      SizedBox(width: 44, child: Text(_pct(done, of), textAlign: TextAlign.right, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: color))),
    ]);
