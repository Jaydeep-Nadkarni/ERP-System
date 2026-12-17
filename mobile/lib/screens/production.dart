import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/auth.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/charts.dart';
import '../widgets/common.dart';
import '../widgets/heat.dart';

class ProductionScreen extends StatelessWidget {
  final bool root;
  const ProductionScreen({super.key, this.root = false});
  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 3,
        child: Scaffold(
          appBar: AppBar(
            automaticallyImplyLeading: !root,
            title: const Row(children: [Text('Production'), SizedBox(width: 8), Sticker('strawberry', size: 26)]),
            bottom: const TabBar(isScrollable: true, tabAlignment: TabAlignment.start, tabs: [Tab(text: 'Entries'), Tab(text: 'Targets'), Tab(text: 'Analytics')]),
          ),
          body: const TabBarView(children: [_Entries(), _Targets(), ProductionAnalytics()]),
        ),
      );
}

// ───────────────────────── entries ─────────────────────────

class _Entries extends StatefulWidget {
  const _Entries();
  @override
  State<_Entries> createState() => _EntriesState();
}

class _EntriesState extends State<_Entries> {
  String record = 'ACTIVE';
  String? status;
  final key = GlobalKey<PagedListState>();

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<Auth>();
    return Scaffold(
      floatingActionButton: auth.can('production.entry.create')
          ? FloatingActionButton.extended(
              heroTag: 'prod-fab',
              icon: const Icon(Icons.add_rounded), label: const Text('Add heat'),
              onPressed: () async {
                final ok = await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => const EntryForm()));
                if (ok == true) key.currentState?.reload();
              },
            )
          : null,
      body: PagedList(
        key: key,
        path: '/production/entries',
        params: {'recordStatus': record, 'status': status},
        searchHint: 'Search item, heat, entry no…',
        emptyTitle: record == 'REVERSED' ? 'No deleted entries' : 'No production entries',
        header: SizedBox(
          height: 46,
          child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(16, 8, 16, 0), children: [
            for (final f in [('ACTIVE', null, 'All'), ('ACTIVE', 'PENDING', 'Pending approval'), ('ACTIVE', 'APPROVED', 'Approved'), ('REVERSED', null, 'Deleted')])
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(f.$3), showCheckmark: false,
                  selected: record == f.$1 && status == f.$2,
                  onSelected: (_) => setState(() { record = f.$1; status = f.$2; }),
                ),
              ),
          ]),
        ),
        itemBuilder: (ctx, r, reload) => _EntryCard(r: r, reload: reload),
      ),
    );
  }
}

class _EntryCard extends StatelessWidget {
  final Map<String, dynamic> r;
  final VoidCallback reload;
  const _EntryCard({required this.r, required this.reload});
  @override
  Widget build(BuildContext context) {
    final s = (r['sheet'] as Map?) ?? {};
    final rej = d0(s['totalRej']);
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => showEntry(context, r, reload),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(color: context.cs.primaryContainer, borderRadius: BorderRadius.circular(8)),
                child: Text(r['heat']?['heatNo']?.toString() ?? '—', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: context.cs.onPrimaryContainer)),
              ),
              const SizedBox(width: 8),
              Text(date(r['entryDate']), style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
              const Spacer(),
              if (r['recordStatus'] == 'REVERSED') const Pill('Deleted', color: bad) else StatusPill(r['status']),
            ]),
            const SizedBox(height: 8),
            Text(r['item']?['name']?.toString() ?? '', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5)),
            Text([r['item']?['customer']?['name'], r['mouldingType']].whereType<Object>().join(' · '), style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
            const SizedBox(height: 10),
            Row(children: [
              _mini(context, 'Poured', '${num0(s['qtyPoured'])} box'),
              _mini(context, 'Castings', num0(s['castings'])),
              _mini(context, 'Good wt', kg(s['goodCastingWeight'], 1)),
              _mini(context, 'Rejected', num0(rej), color: rej > 0 ? bad : null),
            ]),
          ]),
        ),
      ),
    );
  }

  Widget _mini(BuildContext c, String l, String v, {Color? color}) => Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(l, style: TextStyle(fontSize: 10.5, color: c.cs.onSurfaceVariant)),
          Text(v, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: color)),
        ]),
      );
}

void showEntry(BuildContext context, Map<String, dynamic> r, VoidCallback reload) {
  final auth = context.read<Auth>();
  final s = (r['sheet'] as Map?) ?? {};
  showModalBottomSheet(
    context: context, isScrollControlled: true, useSafeArea: true,
    builder: (ctx) => DraggableScrollableSheet(
      expand: false, initialChildSize: 0.75, maxChildSize: 0.95,
      builder: (ctx, sc) => ListView(controller: sc, padding: const EdgeInsets.fromLTRB(20, 0, 20, 24), children: [
        Text(r['item']?['name']?.toString() ?? '', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        Text('${r['entryNo']} · ${date(r['entryDate'])}', style: TextStyle(color: ctx.cs.onSurfaceVariant)),
        const SizedBox(height: 12),
        InfoRow('Customer', r['item']?['customer']?['name']?.toString() ?? '—'),
        InfoRow('Heat number', s['heat']?.toString() ?? '—'),
        InfoRow('PO number', s['poNumber']?.toString() ?? '—'),
        InfoRow('MM / HM', r['mouldingType']?.toString() ?? '—'),
        const Divider(height: 20),
        InfoRow('Qty poured (boxes)', num0(s['qtyPoured'])),
        InfoRow('Unit weight', kg(s['unitWeight'], 3)),
        InfoRow('Box quantity', num0(s['boxQty'])),
        InfoRow('Box weight', kg(s['boxWeight'], 2)),
        InfoRow('No. of castings', num0(s['castings']), bold: true),
        InfoRow('RR weight', kg(s['rrWeight'], 2)),
        InfoRow('Total RR weight', kg(s['totalRrWeight'], 2)),
        InfoRow('Box weight incl. RR', kg(s['boxWeight2'], 2)),
        InfoRow('Total weight', kg(s['totalWeight'], 2), bold: true),
        const Divider(height: 20),
        InfoRow('In-house rejected', num0(s['inHouseRej'])),
        InfoRow('In-house rejected weight', kg(s['inHouseRejWeight'], 2)),
        InfoRow('Customer-end rejected', num0(s['customerEndRej'])),
        InfoRow('In-house QC OK', num0(s['qcOk'])),
        InfoRow('Good casting weight', kg(s['goodCastingWeight'], 2), bold: true),
        InfoRow('Rejection', pct(s['rejectionPct'], 2)),
        const SizedBox(height: 18),
        if (r['recordStatus'] == 'ACTIVE' && (auth.can('production.entry.edit') || (r['createdById'] == auth.user?.id && r['status'] == 'PENDING'))) ...[
          OutlinedButton.icon(
            icon: const Icon(Icons.edit_outlined), label: const Text('Edit / correct entry'),
            onPressed: () async {
              final ok = await Navigator.push<bool>(ctx, MaterialPageRoute(builder: (_) => EditEntryForm(entry: r)));
              if (ok == true) { if (ctx.mounted) Navigator.pop(ctx); reload(); }
            },
          ),
          const SizedBox(height: 10),
        ],
        if (r['recordStatus'] == 'ACTIVE' && r['status'] == 'PENDING' && auth.can('production.entry.approve'))
          Row(children: [
            Expanded(child: OutlinedButton.icon(icon: const Icon(Icons.close), label: const Text('Reject'), onPressed: () => _decide(ctx, r, false, reload))),
            const SizedBox(width: 10),
            Expanded(child: FilledButton.icon(icon: const Icon(Icons.check), label: const Text('Approve'), onPressed: () => _decide(ctx, r, true, reload))),
          ]),
        if (r['recordStatus'] == 'ACTIVE' && auth.can('production.reverse')) ...[
          const SizedBox(height: 10),
          TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: bad),
            icon: const Icon(Icons.delete_outline), label: const Text('Delete entry'),
            onPressed: () async {
              final reason = await askReason(ctx, title: 'Delete this entry?', message: 'Its inspections are reversed too. It stays in the audit log and under "Deleted".');
              if (reason == null) return;
              try {
                await Api.i.delete('/production/entries/${r['id']}', {'reason': reason});
                if (ctx.mounted) { Navigator.pop(ctx); toast(context, 'Entry deleted'); }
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

Future<void> _decide(BuildContext ctx, Map r, bool approve, VoidCallback reload) async {
  try {
    await Api.i.post('/production/entries/${r['id']}/decision', {'approve': approve});
    if (ctx.mounted) { Navigator.pop(ctx); toast(ctx, approve ? 'Approved' : 'Rejected'); }
    reload();
  } catch (e) {
    if (ctx.mounted) toast(ctx, errorText(e), error: true);
  }
}

/// Operators enter only Item, Date, Heat No and Qty poured — everything else is calculated.
class EntryForm extends StatefulWidget {
  const EntryForm({super.key});
  @override
  State<EntryForm> createState() => _EntryFormState();
}

class _EntryFormState extends State<EntryForm> {
  Option? item;
  Map<String, dynamic>? ctx;
  DateTime day = DateTime.now();
  final heat = TextEditingController(); // only the -NN sequence
  final poured = TextEditingController();
  bool busy = false;

  Future<void> _loadItem(Option? o) async {
    setState(() { item = o; ctx = null; });
    if (o == null) return;
    try {
      final r = await Api.i.get('/lookups/items/${o.value}');
      if (mounted) setState(() => ctx = Map<String, dynamic>.from(r));
    } catch (e) {
      if (mounted) toast(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = d0(poured.text);
    final uw = d0(ctx?['unitWeight']);
    final qpb = d0(ctx?['qtyPerBox']);
    final rr = d0(ctx?['rrWeight']);
    final castings = p * qpb;
    final boxW = uw * qpb;
    final ready = item != null && heat.text.trim().isNotEmpty && p > 0;
    return Scaffold(
      appBar: AppBar(title: const Text('Add production entry')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        PickerField(label: 'Item', source: 'items', value: item, onChanged: _loadItem, icon: Icons.category_outlined),
        const SizedBox(height: 12),
        DateField(label: 'Date', value: day, last: DateTime.now(), onChanged: (d) => setState(() => day = d)),
        const SizedBox(height: 12),
        HeatSeqField(date: day, controller: heat, onChanged: () => setState(() {})),
        const SizedBox(height: 12),
        TextField(controller: poured, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Quantity poured (boxes)', prefixIcon: Icon(Icons.view_in_ar_outlined)), onChanged: (_) => setState(() {})),
        const SizedBox(height: 18),
        AnimatedSwitcher(
          duration: const Duration(milliseconds: 300),
          child: ctx == null
              ? const SizedBox.shrink()
              : SectionCard(
                  key: ValueKey(item?.value),
                  title: 'Calculated automatically', icon: Icons.calculate_outlined,
                  child: Column(children: [
                    InfoRow('Customer', ctx!['customer']?['name']?.toString() ?? '—'),
                    InfoRow('Unit weight', kg(uw, 3)),
                    InfoRow('Box quantity', num0(qpb)),
                    InfoRow('Box weight', kg(boxW, 2)),
                    InfoRow('No. of castings', num0(castings), bold: true),
                    InfoRow('RR weight', kg(rr, 2)),
                    InfoRow('Total RR weight', kg(rr * p, 2)),
                    InfoRow('Box weight incl. RR', kg(boxW + rr, 2)),
                    InfoRow('Total weight', kg((boxW + rr) * p, 2), bold: true),
                    InfoRow('Good casting weight (before QC)', kg(castings * uw, 2)),
                    InfoRow('MM / HM', ctx!['mouldingType']?.toString() ?? '—'),
                    InfoRow('Heat number', heatNo(day, heat.text).isEmpty ? '—' : heatNo(day, heat.text), bold: true),
                    FifoPreview(openLines: ctx!['openPoLines'] as List?, castings: castings),
                  ]),
                ),
        ),
        const SizedBox(height: 18),
        FilledButton.icon(
          icon: busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.check_rounded),
          label: const Text('Save entry'),
          onPressed: !ready || busy ? null : () async {
            setState(() => busy = true);
            try {
              final r = await Api.i.post('/production/entries', {'entryDate': iso(day), 'itemId': item!.value, 'heatSeq': heat.text.trim(), 'qtyPoured': poured.text.trim()});
              if (context.mounted) { toast(context, 'Saved ${r['entryNo'] ?? ''}'); Navigator.pop(context, true); }
            } catch (e) {
              if (context.mounted) toast(context, errorText(e), error: true);
            }
            if (mounted) setState(() => busy = false);
          },
        ),
      ]),
    );
  }
}

/// Correct a saved entry (date, heat, qty poured, remarks; item when nothing is inspected yet). Reason required — audited.
class EditEntryForm extends StatefulWidget {
  final Map<String, dynamic> entry;
  const EditEntryForm({super.key, required this.entry});
  @override
  State<EditEntryForm> createState() => _EditEntryFormState();
}

class _EditEntryFormState extends State<EditEntryForm> {
  late Option? item;
  late DateTime day;
  final heat = TextEditingController();
  final poured = TextEditingController();
  final remarks = TextEditingController();
  final reason = TextEditingController();
  Map<String, dynamic>? ctx;
  bool busy = false;

  Map<String, dynamic> get e => widget.entry;
  bool get inspected => ((e['inspections'] as List?) ?? const []).isNotEmpty;

  @override
  void initState() {
    super.initState();
    item = e['item'] == null ? null : Option(e['item']['id'] as int, e['item']['name'].toString());
    day = DateTime.tryParse(e['entryDate'].toString()) ?? DateTime.now();
    final h = e['heat']?['heatNo']?.toString() ?? '';
    final m = RegExp(r'-(\d{1,3})$').firstMatch(h);
    heat.text = m?.group(1) ?? '';
    final q = d0(e['qtyPoured'] ?? e['sheet']?['qtyPoured']);
    poured.text = q == q.roundToDouble() ? q.toInt().toString() : q.toString();
    remarks.text = e['remarks']?.toString() ?? '';
    _loadItem();
  }

  Future<void> _loadItem() async {
    if (item == null) return;
    try {
      final r = await Api.i.get('/lookups/items/${item!.value}');
      if (mounted) setState(() => ctx = Map<String, dynamic>.from(r));
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final p = d0(poured.text);
    final qpb = d0(ctx?['qtyPerBox']);
    final ready = item != null && heat.text.trim().isNotEmpty && p > 0 && reason.text.trim().length >= 3;
    return Scaffold(
      appBar: AppBar(title: Text('Edit ${e['entryNo'] ?? 'entry'}')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (inspected)
          Padding(padding: const EdgeInsets.only(bottom: 10), child: Pill('Inspected — item cannot be changed', color: warn, icon: Icons.lock_outline)),
        IgnorePointer(ignoring: inspected, child: Opacity(opacity: inspected ? 0.6 : 1, child: PickerField(label: 'Item', source: 'items', value: item, onChanged: (o) { setState(() { item = o; ctx = null; }); _loadItem(); }, icon: Icons.category_outlined))),
        const SizedBox(height: 12),
        DateField(label: 'Date', value: day, last: DateTime.now(), onChanged: (d) => setState(() => day = d)),
        const SizedBox(height: 12),
        HeatSeqField(date: day, controller: heat, onChanged: () => setState(() {})),
        const SizedBox(height: 12),
        TextField(controller: poured, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: 'Quantity poured (boxes)', prefixIcon: const Icon(Icons.view_in_ar_outlined), helperText: qpb > 0 ? '= ${num0(p * qpb)} castings' : null), onChanged: (_) => setState(() {})),
        const SizedBox(height: 12),
        TextField(controller: remarks, decoration: const InputDecoration(labelText: 'Remarks', prefixIcon: Icon(Icons.notes_outlined))),
        const SizedBox(height: 12),
        TextField(controller: reason, decoration: const InputDecoration(labelText: 'Reason for correction (required)', prefixIcon: Icon(Icons.history_edu_outlined)), onChanged: (_) => setState(() {})),
        const SizedBox(height: 8),
        Text('Stock, PO allocation (FIFO) and inspections are adjusted automatically. The change is kept in the audit log.', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
        const SizedBox(height: 18),
        FilledButton.icon(
          icon: busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.save_outlined),
          label: const Text('Save correction'),
          onPressed: !ready || busy ? null : () async {
            setState(() => busy = true);
            try {
              await Api.i.put('/production/entries/${e['id']}', {
                'entryDate': iso(day), if (!inspected) 'itemId': item!.value, 'heatSeq': heat.text.trim(),
                'qtyPoured': poured.text.trim(), 'remarks': remarks.text.trim(), 'reason': reason.text.trim(),
              });
              if (context.mounted) { toast(context, 'Entry corrected'); Navigator.pop(context, true); }
            } catch (err) {
              if (context.mounted) toast(context, errorText(err), error: true);
            }
            if (mounted) setState(() => busy = false);
          },
        ),
      ]),
    );
  }
}

// ───────────────────────── monthly targets ─────────────────────────

class _Targets extends StatefulWidget {
  const _Targets();
  @override
  State<_Targets> createState() => _TargetsState();
}

class _TargetsState extends State<_Targets> {
  int year = DateTime.now().year;
  int k = 0;
  @override
  Widget build(BuildContext context) {
    final canEdit = context.watch<Auth>().can('production.plan.manage');
    return AsyncView(
      reloadKey: '$year$k',
      load: () => Api.i.get('/production/targets', {'year': year}),
      builder: (context, d, reload) {
        final months = d['months'] as List;
        final t = d['totals'] as Map;
        return RefreshIndicator(
          onRefresh: reload,
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 12, 16, 32), children: [
            Row(children: [
              IconButton(onPressed: () => setState(() => year--), icon: const Icon(Icons.chevron_left)),
              Expanded(child: Text('$year', textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800))),
              IconButton(onPressed: () => setState(() => year++), icon: const Icon(Icons.chevron_right)),
            ]),
            KpiGrid(children: [
              KpiCard(label: 'Year target', value: num0(t['target']), unit: 'kg', icon: Icons.flag_rounded, accent: true),
              KpiCard(label: 'Produced (good)', value: num0(t['actual']), unit: 'kg', icon: Icons.local_fire_department_rounded,
                  sub: d0(t['target']) > 0 ? '${pct(d0(t['actual']) / d0(t['target']) * 100)} of months with a target' : null),
            ]),
            const SizedBox(height: 12),
            for (final m in months)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Card(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(16),
                    onTap: canEdit ? () => _edit(m) : null,
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Text(m['label'].toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                          const SizedBox(width: 8),
                          if (m['state'] == 'RUNNING') const Pill('This month', color: info),
                          const Spacer(),
                          Text(m['target'] == null ? 'No target' : '${num0(m['target'])} kg', style: TextStyle(fontWeight: FontWeight.w700, color: m['target'] == null ? context.cs.onSurfaceVariant : null)),
                          if (canEdit) const Padding(padding: EdgeInsets.only(left: 6), child: Icon(Icons.edit_outlined, size: 16)),
                        ]),
                        const SizedBox(height: 8),
                        ProgressBar(value: d0(m['achievementPct']) / 100, marker: m['state'] == 'RUNNING' ? d0(m['expectedPct']) / 100 : null,
                            color: m['achievementPct'] == null ? Colors.grey : d0(m['achievementPct']) >= (m['state'] == 'RUNNING' ? d0(m['expectedPct']) * 0.9 : 100) ? good : warn),
                        const SizedBox(height: 4),
                        Text('${num0(m['actual'])} kg produced${m['achievementPct'] != null ? ' · ${pct(m['achievementPct'])}' : ''}', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
                      ]),
                    ),
                  ),
                ),
              ),
          ]),
        );
      },
    );
  }

  Future<void> _edit(Map m) async {
    final ctl = TextEditingController(text: m['target'] == null ? '' : '${m['target']}');
    final v = await showDialog<String>(context: context, builder: (c) => AlertDialog(
          title: Text('Target · ${m['label']}'),
          content: TextField(controller: ctl, autofocus: true, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Monthly target (kg good castings)', suffixText: 'kg')),
          actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(c, ctl.text), child: const Text('Save'))],
        ));
    if (v == null) return;
    try {
      await Api.i.put('/production/targets/${m['month']}', {'targetWeight': v.trim().isEmpty ? null : v.trim()});
      setState(() => k++);
      if (mounted) toast(context, 'Target saved');
    } catch (e) {
      if (mounted) toast(context, errorText(e), error: true);
    }
  }
}

// ───────────────────────── analytics ─────────────────────────

class ProductionAnalytics extends StatefulWidget {
  const ProductionAnalytics({super.key});
  @override
  State<ProductionAnalytics> createState() => _ProductionAnalyticsState();
}

class _ProductionAnalyticsState extends State<ProductionAnalytics> {
  String preset = 'thisMonth';
  int? itemId;
  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.only(top: 12, bottom: 32), children: [
        RangeChips(value: preset, onChanged: (v) => setState(() => preset = v)),
        AsyncView(
          reloadKey: '$preset$itemId',
          load: () => Api.i.get('/analytics/production', {'preset': preset, 'itemId': itemId}),
          builder: (context, d, _) {
            final k = d['kpis'] as Map;
            return Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (itemId != null)
                  Align(alignment: Alignment.centerLeft, child: InputChip(label: Text('Item: ${(d['byItem'] as List).firstWhere((x) => x['itemId'] == itemId, orElse: () => {'item': '#$itemId'})['item']}'), onDeleted: () => setState(() => itemId = null))),
                KpiGrid(children: [
                  KpiCard(label: 'Good weight', value: num0(k['weight']?['value'] ?? k['goodWeight']?['value'] ?? k['weight']), unit: 'kg', accent: true, icon: Icons.scale_rounded, change: toD(k['weight']?['changePct'])),
                  KpiCard(label: 'Castings', value: num0(k['qty']?['value'] ?? k['qty']), icon: Icons.category_rounded, change: toD(k['qty']?['changePct'])),
                  KpiCard(label: 'Heats', value: num0(k['heats']?['value'] ?? k['heats']), icon: Icons.local_fire_department_rounded),
                  KpiCard(label: 'Target', value: k['achievementPct'] == null ? '—' : pct(k['achievementPct']), icon: Icons.flag_rounded, sub: k['target'] == null ? 'no target' : '${num0(k['target'])} kg'),
                ]),
                const SizedBox(height: 14),
                SectionCard(title: 'Trend', subtitle: 'kg', child: TrendChart(data: d['trend'] as List, unit: 'kg', series: const [Series('good_weight', 'Good'), Series('weight', 'Total')])),
                const SizedBox(height: 14),
                SectionCard(title: 'By item', subtitle: 'Tap an item to filter everything', child: BarList(
                  data: d['byItem'] as List, label: (r) => r['item'].toString(), value: (r) => d0(r['weight']), unit: 'kg',
                  onTap: (r) => setState(() => itemId = itemId == r['itemId'] ? null : r['itemId'] as int?),
                  selected: (r) => r['itemId'] == itemId,
                )),
                const SizedBox(height: 14),
                SectionCard(title: 'HM / MM', child: Donut(data: d['byHmMm'] as List, label: (r) => (r['type'] ?? '—').toString(), value: (r) => d0(r['weight']), unit: 'kg')),
                const SizedBox(height: 14),
                SectionCard(title: 'By customer', child: BarList(data: d['byCustomer'] as List, label: (r) => (r['customer'] ?? '—').toString(), value: (r) => d0(r['weight']), unit: 'kg')),
              ]),
            );
          },
        ),
      ]);
}
