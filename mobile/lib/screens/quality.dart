import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/auth.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/charts.dart';
import '../widgets/common.dart';
import '../widgets/heat.dart';

const stages = ['PRODUCTION', 'FETTLING', 'MACHINING', 'FINAL', 'CUSTOMER_END', 'VENDOR'];
const stageLabels = {
  'PRODUCTION': 'Production', 'FETTLING': 'Fettling', 'MACHINING': 'Machining', 'FINAL': 'Final',
  'CUSTOMER_END': 'Customer end', 'VENDOR': 'Vendor', 'IN_HOUSE_UNLINKED': 'In-house (unlinked)',
};

class QualityScreen extends StatelessWidget {
  final bool root;
  const QualityScreen({super.key, this.root = false});
  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 2,
        child: Scaffold(
          appBar: AppBar(
            automaticallyImplyLeading: !root,
            title: const Row(children: [Text('Quality'), SizedBox(width: 8), Sticker('flower', size: 26)]),
            bottom: const TabBar(tabs: [Tab(text: 'Inspections'), Tab(text: 'Rejection analysis')]),
          ),
          body: const TabBarView(children: [_Inspections(), QualityExplorer()]),
        ),
      );
}

class _Inspections extends StatefulWidget {
  const _Inspections();
  @override
  State<_Inspections> createState() => _InspectionsState();
}

class _InspectionsState extends State<_Inspections> {
  String record = 'ACTIVE';
  String? stage;
  final key = GlobalKey<PagedListState>();
  @override
  Widget build(BuildContext context) {
    final auth = context.watch<Auth>();
    return Scaffold(
      floatingActionButton: auth.can('quality.inspection.create')
          ? FloatingActionButton.extended(
              heroTag: 'qc-fab', icon: const Icon(Icons.fact_check_outlined), label: const Text('Inspect'),
              onPressed: () async {
                final ok = await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => const InspectionForm()));
                if (ok == true) key.currentState?.reload();
              },
            )
          : null,
      body: PagedList(
        key: key,
        path: '/production/inspections',
        params: {'recordStatus': record, 'stage': stage},
        searchHint: 'Search item, heat, inspection no…',
        emptyTitle: 'No inspections',
        header: SizedBox(
          height: 46,
          child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(16, 8, 16, 0), children: [
            Padding(padding: const EdgeInsets.only(right: 6), child: ChoiceChip(label: const Text('All'), showCheckmark: false, selected: record == 'ACTIVE' && stage == null, onSelected: (_) => setState(() { record = 'ACTIVE'; stage = null; }))),
            for (final s in stages)
              Padding(padding: const EdgeInsets.only(right: 6), child: ChoiceChip(label: Text(stageLabels[s]!), showCheckmark: false, selected: record == 'ACTIVE' && stage == s, onSelected: (_) => setState(() { record = 'ACTIVE'; stage = s; }))),
            ChoiceChip(label: const Text('Deleted'), showCheckmark: false, selected: record == 'REVERSED', onSelected: (_) => setState(() { record = 'REVERSED'; stage = null; })),
          ]),
        ),
        itemBuilder: (ctx, r, reload) {
          final rej = d0(r['rejectedQty']);
          return Card(
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: () => _show(ctx, r, reload),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(children: [
                  Container(
                    width: 52, height: 52,
                    decoration: BoxDecoration(color: (rej > 0 ? bad : good).withValues(alpha: 0.12), borderRadius: BorderRadius.circular(14)),
                    child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Text(pct(r['rejectionPct'], 1), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5, color: rej > 0 ? bad : good)),
                      Text('rej', style: TextStyle(fontSize: 9.5, color: rej > 0 ? bad : good)),
                    ]),
                  ),
                  const SizedBox(width: 12),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(r['item']?['name']?.toString() ?? '', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                    const SizedBox(height: 2),
                    Text('${r['heat']?['heatNo'] ?? '—'} · ${date(r['inspectionDate'])}', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
                    const SizedBox(height: 6),
                    Row(children: [
                      Pill(stageLabels[r['stage']] ?? r['stage'].toString(), color: ['CUSTOMER_END', 'VENDOR'].contains(r['stage']) ? warn : info),
                      const SizedBox(width: 6),
                      Text('${num0(r['inspectedQty'])} inspected · ${num0(rej)} rejected', style: const TextStyle(fontSize: 12)),
                    ]),
                  ])),
                  if (r['recordStatus'] == 'REVERSED') const Pill('Deleted', color: bad),
                ]),
              ),
            ),
          );
        },
      ),
    );
  }

  void _show(BuildContext context, Map<String, dynamic> r, VoidCallback reload) {
    final auth = context.read<Auth>();
    showModalBottomSheet(
      context: context, isScrollControlled: true, useSafeArea: true,
      builder: (ctx) => DraggableScrollableSheet(
        expand: false, initialChildSize: 0.7, maxChildSize: 0.95,
        builder: (ctx, sc) => ListView(controller: sc, padding: const EdgeInsets.fromLTRB(20, 0, 20, 24), children: [
          Text(r['item']?['name']?.toString() ?? '', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          Text('${r['inspectionNo']} · ${date(r['inspectionDate'])}', style: TextStyle(color: ctx.cs.onSurfaceVariant)),
          const SizedBox(height: 12),
          InfoRow('Customer', r['item']?['customer']?['name']?.toString() ?? '—'),
          InfoRow('Heat number', r['heat']?['heatNo']?.toString() ?? '—'),
          InfoRow('Stage', stageLabels[r['stage']] ?? '${r['stage']}'),
          InfoRow('Production entry', r['productionEntry']?['entryNo']?.toString() ?? '—'),
          InfoRow('Unit weight', kg(r['unitWeight'], 3)),
          InfoRow('Inspected', num0(r['inspectedQty'])),
          InfoRow('Accepted', num0(r['acceptedQty'])),
          InfoRow('Rejected', num0(r['rejectedQty']), bold: true),
          InfoRow('Rejected weight', kg(r['rejectedWeight'], 2)),
          InfoRow('Rejection', pct(r['rejectionPct'], 2)),
          if (r['inspectorName'] != null) InfoRow('Inspector', r['inspectorName'].toString()),
          if (r['remarks'] != null) InfoRow('Remarks', r['remarks'].toString()),
          if ((r['rejections'] as List?)?.isNotEmpty == true) ...[
            const SizedBox(height: 14),
            const Text('Why it was rejected', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
            const SizedBox(height: 6),
            for (final x in r['rejections'] as List)
              Card(
                margin: const EdgeInsets.only(top: 8),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [Expanded(child: Text(x['defect']?['name']?.toString() ?? 'Defect', style: const TextStyle(fontWeight: FontWeight.w700))), Pill('${num0(x['qty'])} pcs', color: bad)]),
                    if (x['reason'] != null) Text('Reason: ${x['reason']}', style: const TextStyle(fontSize: 12.5)),
                    Text('Root cause: ${x['rootCause'] ?? 'Not recorded'}', style: const TextStyle(fontSize: 12.5)),
                    Text('Action: ${x['correctiveAction'] ?? 'Not recorded'}', style: const TextStyle(fontSize: 12.5)),
                  ]),
                ),
              ),
          ],
          if (r['recordStatus'] == 'ACTIVE' && auth.can('quality.reverse')) ...[
            const SizedBox(height: 14),
            TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: bad), icon: const Icon(Icons.delete_outline), label: const Text('Delete inspection'),
              onPressed: () async {
                final reason = await askReason(ctx, title: 'Delete this inspection?', message: 'It is reversed (stock corrected) and kept in the audit log.');
                if (reason == null) return;
                try {
                  await Api.i.delete('/production/inspections/${r['id']}', {'reason': reason});
                  if (ctx.mounted) { Navigator.pop(ctx); toast(context, 'Inspection deleted'); }
                  reload();
                } catch (e) {
                  if (ctx.mounted) toast(ctx, errorText(e), error: true);
                }
              },
            ),
          ],
        ]),
      ),
    );
  }
}

// ───────────────────────── inspection form ─────────────────────────

class _Rej {
  Option? defect;
  final qty = TextEditingController();
  final reason = TextEditingController();
  final rootCause = TextEditingController();
  final action = TextEditingController();
}

class InspectionForm extends StatefulWidget {
  const InspectionForm({super.key});
  @override
  State<InspectionForm> createState() => _InspectionFormState();
}

class _InspectionFormState extends State<InspectionForm> {
  Option? item;
  double unitWeight = 0;
  DateTime day = DateTime.now();
  String stage = 'FINAL';
  final heat = TextEditingController();
  final inspected = TextEditingController();
  final inspector = TextEditingController();
  final remarks = TextEditingController();
  final rejs = <_Rej>[];
  Map<String, Map<String, double>> heats = {}; // heatNo -> {produced, open}
  bool busy = false;

  Future<void> _item(Option? o) async {
    setState(() { item = o; heats = {}; unitWeight = 0; });
    if (o == null) return;
    try {
      final r = await Future.wait([
        Api.i.get('/lookups/items/${o.value}'),
        Api.i.get('/production/heats/for-item', {'itemId': o.value}),
      ]);
      final h = <String, Map<String, double>>{};
      for (final e in (r[1] as List)) {
        h[e['heatNo'].toString()] = {'produced': d0(e['produced']), 'open': d0(e['uninspected'])};
      }
      if (mounted) setState(() { unitWeight = d0(r[0]['unitWeight']); heats = h; });
    } catch (e) {
      if (mounted) toast(context, errorText(e), error: true);
    }
  }

  double get rejected => rejs.fold(0, (a, r) => a + d0(r.qty.text));

  String? get problem {
    if (item == null) return 'Choose the item';
    if (d0(inspected.text) <= 0) return 'Enter the inspected quantity';
    if (rejected > d0(inspected.text)) return 'Rejected is more than inspected';
    for (var i = 0; i < rejs.length; i++) {
      final r = rejs[i];
      if (r.defect == null || d0(r.qty.text) <= 0) return 'Rejection ${i + 1}: choose the defect and quantity';
      if (r.rootCause.text.trim().length < 2 || r.action.text.trim().length < 2) return 'Rejection ${i + 1}: root cause and corrective action are required';
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final h = heats[heat.text.trim()];
    final outside = ['CUSTOMER_END', 'VENDOR'].contains(stage);
    return Scaffold(
      appBar: AppBar(title: const Text('Quality inspection')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        PickerField(label: 'Item', source: 'items', value: item, onChanged: _item, icon: Icons.category_outlined),
        const SizedBox(height: 12),
        // Heat of the rejected item: dropdown of every heat this item was produced in
        InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: item == null ? () => toast(context, 'Choose the item first') : () async {
            final picked = await pickHeat(context, itemId: item!.value, current: heat.text.trim());
            if (picked == null) return;
            heat.text = picked['heatNo'].toString();
            final o = d0(picked['uninspected']);
            if (o > 0 && inspected.text.isEmpty && !['CUSTOMER_END', 'VENDOR'].contains(stage)) inspected.text = num0(o).replaceAll(',', '');
            setState(() {});
          },
          child: InputDecorator(
            decoration: InputDecoration(
              labelText: 'Heat number', prefixIcon: const Icon(Icons.local_fire_department_rounded, color: Colors.deepOrange),
              suffixIcon: const Icon(Icons.arrow_drop_down_rounded),
              helperText: item == null ? 'Choose the item first' : heats.isEmpty ? 'Tap to choose or type' : '${heats.length} heats produced for this item — tap to choose',
            ),
            child: Text(heat.text.isEmpty ? 'Choose heat' : heat.text, style: TextStyle(fontWeight: heat.text.isEmpty ? FontWeight.w400 : FontWeight.w800, color: heat.text.isEmpty ? context.cs.onSurfaceVariant : null)),
          ),
        ),
        if (h != null)
          Padding(padding: const EdgeInsets.only(top: 6, left: 4), child: Text('Produced ${num0(h['produced'])} · ${num0(h['open'])} not inspected yet', style: const TextStyle(color: info, fontSize: 12.5, fontWeight: FontWeight.w600))),
        const SizedBox(height: 12),
        DateField(label: 'Inspection date', value: day, last: DateTime.now(), onChanged: (d) => setState(() => day = d)),
        const SizedBox(height: 12),
        const Text('Stage', style: TextStyle(fontWeight: FontWeight.w600)),
        const SizedBox(height: 6),
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final s in stages) ChoiceChip(label: Text(stageLabels[s]!), selected: stage == s, onSelected: (_) => setState(() => stage = s)),
        ]),
        if (outside) Padding(padding: const EdgeInsets.only(top: 6), child: Text('Rejected outside the plant — recorded for analysis, finished-goods stock is not changed.', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant))),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(child: TextField(controller: inspected, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Inspected qty'), onChanged: (_) => setState(() {}))),
          const SizedBox(width: 10),
          Expanded(child: InputDecorator(decoration: const InputDecoration(labelText: 'Unit weight'), child: Text(unitWeight == 0 ? '—' : kg(unitWeight, 3)))),
        ]),
        const SizedBox(height: 12),
        TextField(controller: inspector, decoration: const InputDecoration(labelText: 'Inspector (optional)', prefixIcon: Icon(Icons.badge_outlined))),
        const SizedBox(height: 18),
        Row(children: [
          const Expanded(child: Text('Rejections', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
          TextButton.icon(onPressed: () => setState(() => rejs.add(_Rej())), icon: const Icon(Icons.add), label: const Text('Add rejection')),
        ]),
        if (rejs.isEmpty) Text('No rejection — all castings accepted.', style: TextStyle(color: context.cs.onSurfaceVariant)),
        for (var i = 0; i < rejs.length; i++)
          Card(
            margin: const EdgeInsets.only(top: 10),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(children: [
                Row(children: [
                  Text('Rejection ${i + 1}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  const Spacer(),
                  IconButton(icon: const Icon(Icons.delete_outline, color: bad), onPressed: () => setState(() => rejs.removeAt(i))),
                ]),
                PickerField(label: 'Defect', source: 'defects', value: rejs[i].defect, onChanged: (o) => setState(() => rejs[i].defect = o), icon: Icons.report_outlined),
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(child: TextField(controller: rejs[i].qty, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Qty'), onChanged: (_) => setState(() {}))),
                  const SizedBox(width: 10),
                  Expanded(child: InputDecorator(decoration: const InputDecoration(labelText: 'Weight'), child: Text(kg(d0(rejs[i].qty.text) * unitWeight, 2)))),
                ]),
                const SizedBox(height: 10),
                TextField(controller: rejs[i].reason, decoration: const InputDecoration(labelText: 'Reason (optional)')),
                const SizedBox(height: 10),
                TextField(controller: rejs[i].rootCause, decoration: const InputDecoration(labelText: 'Root cause *'), onChanged: (_) => setState(() {})),
                const SizedBox(height: 10),
                TextField(controller: rejs[i].action, decoration: const InputDecoration(labelText: 'Corrective action *'), onChanged: (_) => setState(() {})),
              ]),
            ),
          ),
        const SizedBox(height: 14),
        SectionCard(
          title: 'Summary', icon: Icons.summarize_outlined,
          child: Column(children: [
            InfoRow('Inspected', num0(d0(inspected.text))),
            InfoRow('Rejected', num0(rejected), bold: true),
            InfoRow('Accepted', num0(d0(inspected.text) - rejected)),
            InfoRow('Rejected weight', kg(rejected * unitWeight, 2)),
            InfoRow('Rejection', d0(inspected.text) > 0 ? pct(rejected / d0(inspected.text) * 100, 2) : '—'),
          ]),
        ),
        const SizedBox(height: 12),
        TextField(controller: remarks, maxLines: 2, decoration: const InputDecoration(labelText: 'Remarks (optional)')),
        const SizedBox(height: 16),
        if (problem != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(problem!, style: const TextStyle(color: warn, fontWeight: FontWeight.w600))),
        FilledButton.icon(
          icon: busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.check_rounded),
          label: const Text('Save inspection'),
          onPressed: problem != null || busy ? null : () async {
            setState(() => busy = true);
            try {
              await Api.i.post('/production/inspections', {
                'inspectionDate': iso(day), 'stage': stage, 'itemId': item!.value, 'heatNo': heat.text.trim().isEmpty ? null : heat.text.trim(),
                'inspectedQty': inspected.text.trim(), 'inspectorName': inspector.text.trim(), 'remarks': remarks.text.trim(),
                'rejections': [
                  for (final r in rejs)
                    {'defectId': r.defect!.value, 'qty': r.qty.text.trim(), 'reason': r.reason.text.trim(), 'rootCause': r.rootCause.text.trim(), 'correctiveAction': r.action.text.trim()},
                ],
              });
              if (context.mounted) { toast(context, 'Inspection saved'); Navigator.pop(context, true); }
            } catch (e) {
              if (context.mounted) toast(context, errorText(e), error: true);
            }
            if (mounted) setState(() => busy = false);
          },
        ),
        const SizedBox(height: 24),
      ]),
    );
  }
}

// ───────────────────────── rejection explorer (Power BI style cross-filter) ─────────────────────────

class QualityExplorer extends StatefulWidget {
  const QualityExplorer({super.key});
  @override
  State<QualityExplorer> createState() => _QualityExplorerState();
}

class _QualityExplorerState extends State<QualityExplorer> {
  String preset = 'thisMonth';
  final sel = <String, dynamic>{}; // defectId, itemId, customerId, stage, rootCause, heatNo
  final labels = <String, String>{};

  void toggle(String key, dynamic id, String label) {
    setState(() {
      if (sel[key] == id) { sel.remove(key); labels.remove(key); } else { sel[key] = id; labels[key] = label; }
    });
  }

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.only(top: 12, bottom: 32), children: [
        RangeChips(value: preset, onChanged: (v) => setState(() => preset = v)),
        if (sel.isNotEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: Wrap(spacing: 6, runSpacing: 6, children: [
              for (final k in sel.keys.toList()) InputChip(label: Text(labels[k]!), onDeleted: () => setState(() { sel.remove(k); labels.remove(k); })),
              ActionChip(label: const Text('Clear all'), onPressed: () => setState(() { sel.clear(); labels.clear(); })),
            ]),
          ),
        AsyncView(
          reloadKey: '$preset$sel',
          load: () => Api.i.get('/analytics/quality-explore', {'preset': preset, ...sel.map((k, v) => MapEntry(k, v.toString()))}),
          builder: (context, d, _) {
            final t = d['totals'] as Map;
            Widget bars(String title, String key, List rows, {String unit = 'pcs'}) => SectionCard(
                  title: title, subtitle: 'Tap to filter everything',
                  child: BarList(data: rows, label: (r) => r['label'].toString(), value: (r) => d0(r['qty']), unit: unit,
                      onTap: (r) => toggle(key, r['id'], r['label'].toString()), selected: (r) => sel[key] == r['id']),
                );
            return Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                KpiGrid(children: [
                  KpiCard(label: 'Rejected', value: num0(t['qty']), unit: 'pcs', accent: true, icon: Icons.report_rounded),
                  KpiCard(label: 'Rejected weight', value: num0(t['weight']), unit: 'kg', icon: Icons.scale_rounded),
                  KpiCard(label: 'Items involved', value: '${t['items']}', icon: Icons.category_rounded),
                  KpiCard(label: 'Defect types', value: '${t['defects']}', icon: Icons.bug_report_rounded),
                ]),
                const SizedBox(height: 14),
                SectionCard(title: 'Defects', subtitle: 'Tap a defect to see the items involved', child: Donut(data: d['defects'] as List, label: (r) => r['label'].toString(), value: (r) => d0(r['qty']), unit: 'pcs')),
                const SizedBox(height: 14),
                bars('By defect', 'defectId', d['defects'] as List),
                const SizedBox(height: 14),
                bars('By item', 'itemId', d['items'] as List),
                const SizedBox(height: 14),
                bars('By stage', 'stage', (d['stages'] as List).map((s) => {...s as Map, 'label': stageLabels[s['label']] ?? s['label']}).toList()),
                const SizedBox(height: 14),
                bars('Root causes', 'rootCause', d['rootCauses'] as List),
                const SizedBox(height: 14),
                bars('By customer', 'customerId', d['customers'] as List),
                const SizedBox(height: 14),
                SectionCard(
                  title: 'Details', subtitle: '${(d['records'] as List).length} rejection records', padding: const EdgeInsets.only(bottom: 6),
                  child: Column(children: [
                    for (final r in (d['records'] as List).take(40))
                      ListTile(
                        dense: true,
                        title: Text('${r['item']} · ${r['defect']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text('${shortDate(r['date'])} · ${r['heatNo'] ?? '—'} · ${stageLabels[r['stage']] ?? r['stage']}\nRoot cause: ${r['rootCause'] ?? 'Not recorded'}'),
                        isThreeLine: true,
                        trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                          Text('${num0(r['qty'])} pcs', style: const TextStyle(fontWeight: FontWeight.w800, color: bad)),
                          Text(kg(r['weight'], 1), style: const TextStyle(fontSize: 11)),
                        ]),
                      ),
                  ]),
                ),
              ]),
            );
          },
        ),
      ]);
}
