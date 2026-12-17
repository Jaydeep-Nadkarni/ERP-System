import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/theme.dart';
import 'common.dart';

/// Heat numbers follow `<day><month letter A–L><YY>-<NN>`, e.g. 16L26-02 = 16 Dec 2026, heat 2.
String heatPrefix(DateTime d) => '${d.day}${'ABCDEFGHIJKL'[d.month - 1]}${(d.year % 100).toString().padLeft(2, '0')}';
String heatNo(DateTime d, String seq) => seq.trim().isEmpty ? '' : '${heatPrefix(d)}-${int.tryParse(seq.trim())?.toString().padLeft(2, '0') ?? seq.trim()}';

/// Only the last "-NN" is typed; the date part comes from the entry date. Shows the day's heats as chips.
class HeatSeqField extends StatefulWidget {
  final DateTime date;
  final TextEditingController controller;
  final VoidCallback? onChanged;
  const HeatSeqField({super.key, required this.date, required this.controller, this.onChanged});
  @override
  State<HeatSeqField> createState() => _HeatSeqFieldState();
}

class _HeatSeqFieldState extends State<HeatSeqField> {
  Map<String, dynamic>? day;
  String? loadedFor;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(HeatSeqField old) {
    super.didUpdateWidget(old);
    if (iso(old.date) != iso(widget.date)) _load();
  }

  Future<void> _load() async {
    final d = iso(widget.date);
    loadedFor = d;
    try {
      final r = await Api.i.get('/production/heats/day', {'date': d});
      if (!mounted || loadedFor != d) return;
      setState(() => day = Map<String, dynamic>.from(r));
      if (widget.controller.text.trim().isEmpty && r['next'] != null) {
        widget.controller.text = r['next'].toString();
        widget.onChanged?.call();
      }
    } catch (_) {
      if (mounted) setState(() => day = null);
    }
  }

  void _set(String v) {
    widget.controller.text = v;
    widget.onChanged?.call();
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final heats = ((day?['heats'] as List?) ?? const []).cast<Map>();
    final full = heatNo(widget.date, widget.controller.text);
    final existing = heats.any((h) => h['heatNo'] == full);
    final seq = int.tryParse(widget.controller.text.trim()) ?? 0;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      TextField(
        controller: widget.controller,
        keyboardType: TextInputType.number,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(3)],
        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
        decoration: InputDecoration(
          labelText: 'Heat number (type only the last digits)',
          prefixIcon: const Icon(Icons.local_fire_department_rounded, color: Colors.deepOrange),
          prefixText: '${heatPrefix(widget.date)}-',
          prefixStyle: TextStyle(fontWeight: FontWeight.w800, fontSize: 17, color: context.cs.onSurfaceVariant),
          suffixIcon: Row(mainAxisSize: MainAxisSize.min, children: [
            IconButton(visualDensity: VisualDensity.compact, icon: const Icon(Icons.remove_circle_outline), onPressed: seq > 1 ? () => _set('${seq - 1}'.padLeft(2, '0')) : null),
            IconButton(visualDensity: VisualDensity.compact, icon: const Icon(Icons.add_circle_outline), onPressed: () => _set('${seq + 1}'.padLeft(2, '0'))),
          ]),
        ),
        onChanged: (_) { widget.onChanged?.call(); setState(() {}); },
      ),
      const SizedBox(height: 6),
      Row(children: [
        if (full.isNotEmpty) Text(full, style: const TextStyle(fontWeight: FontWeight.w800)),
        const SizedBox(width: 8),
        if (full.isNotEmpty) Pill(existing ? 'existing heat — adds to it' : 'new heat', color: existing ? info : good),
      ]),
      if (heats.isNotEmpty || day?['next'] != null) ...[
        const SizedBox(height: 6),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(children: [
            for (final h in heats)
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  visualDensity: VisualDensity.compact,
                  label: Text('-${h['seq'] ?? ''}  ·  ${num0(h['castings'])} pcs', style: const TextStyle(fontSize: 12)),
                  selected: h['heatNo'] == full,
                  onSelected: (_) => _set(h['seq']?.toString() ?? ''),
                ),
              ),
            if (day?['next'] != null)
              ActionChip(visualDensity: VisualDensity.compact, avatar: const Icon(Icons.add, size: 16), label: Text('new -${day!['next']}', style: const TextStyle(fontSize: 12)), onPressed: () => _set(day!['next'].toString())),
          ]),
        ),
      ],
    ]);
  }
}

/// FIFO split of a new production quantity over the item's open PO lines (oldest PO first).
({List<Map<String, dynamic>> parts, double stock}) fifoSplit(List? openLines, double castings) {
  var left = castings;
  final parts = <Map<String, dynamic>>[];
  for (final l in (openLines ?? const [])) {
    if (left <= 0) break;
    final pending = d0(l['pendingProductionQty'] ?? l['pendingQty']);
    if (pending <= 0) continue;
    final take = left < pending ? left : pending;
    parts.add({'poNumber': l['poNumber'], 'qty': take, 'pending': pending});
    left -= take;
  }
  return (parts: parts, stock: left > 0 ? left : 0);
}

class FifoPreview extends StatelessWidget {
  final List? openLines;
  final double castings;
  const FifoPreview({super.key, required this.openLines, required this.castings});
  @override
  Widget build(BuildContext context) {
    if ((openLines ?? const []).isEmpty) return const InfoRow('PO', 'No open PO — goes to stock');
    if (castings <= 0) return InfoRow('PO (oldest first)', openLines!.first['poNumber']?.toString() ?? '—');
    final s = fifoSplit(openLines, castings);
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('PO allocation (FIFO — oldest PO finished first)', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant, fontWeight: FontWeight.w600)),
        const SizedBox(height: 6),
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final p in s.parts) Pill('${p['poNumber']}: ${num0(p['qty'])} pcs', color: const Color(0xFF7C3AED), icon: Icons.receipt_long_outlined),
          if (s.stock > 0) Pill('Stock: ${num0(s.stock)} pcs', color: info, icon: Icons.inventory_2_outlined),
        ]),
      ]),
    );
  }
}

/// Quality: pick the heat of the rejected item from ALL heats it was produced in (latest first). Free text allowed.
Future<Map<String, dynamic>?> pickHeat(BuildContext context, {required int itemId, String? current}) => showModalBottomSheet<Map<String, dynamic>>(
      context: context, isScrollControlled: true, useSafeArea: true,
      builder: (_) => _HeatSheet(itemId: itemId, current: current),
    );

class _HeatSheet extends StatefulWidget {
  final int itemId;
  final String? current;
  const _HeatSheet({required this.itemId, this.current});
  @override
  State<_HeatSheet> createState() => _HeatSheetState();
}

class _HeatSheetState extends State<_HeatSheet> {
  List<Map<String, dynamic>>? heats;
  String q = '';
  Object? err;

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _load() {
    Api.i.get('/production/heats/for-item', {'itemId': widget.itemId}).then((r) {
      if (mounted) setState(() => heats = (r as List).map((e) => Map<String, dynamic>.from(e)).toList());
    }).catchError((e) {
      if (mounted) setState(() => err = e);
    });
  }

  @override
  Widget build(BuildContext context) {
    final list = (heats ?? const []).where((h) => q.isEmpty || h['heatNo'].toString().toUpperCase().contains(q.toUpperCase())).toList();
    return DraggableScrollableSheet(
      expand: false, initialChildSize: 0.8, maxChildSize: 0.95,
      builder: (ctx, sc) => Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
          child: TextField(
            autofocus: false,
            textCapitalization: TextCapitalization.characters,
            decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: 'Search or type a heat number', suffixIcon: q.isEmpty ? null : TextButton(onPressed: () => Navigator.pop(context, {'heatNo': q.toUpperCase(), 'free': true}), child: const Text('Use'))),
            onChanged: (v) => setState(() => q = v.trim()),
            onSubmitted: (v) { if (v.trim().isNotEmpty) Navigator.pop(context, list.isNotEmpty && list.first['heatNo'] == v.trim().toUpperCase() ? list.first : {'heatNo': v.trim().toUpperCase(), 'free': true}); },
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Align(alignment: Alignment.centerLeft, child: Text(heats == null ? 'Loading heats…' : '${list.length} heat${list.length == 1 ? '' : 's'} of this item', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant))),
        ),
        Expanded(
          child: err != null
              ? ErrorView(error: err!, onRetry: () { setState(() { err = null; heats = null; }); _load(); })
              : heats == null
                  ? const LoadingList()
                  : list.isEmpty
                      ? EmptyView(title: q.isEmpty ? 'No production for this item yet' : 'No produced heat matches', message: q.isEmpty ? null : 'Tap "Use" to enter $q anyway (customer-end / vendor).')
                      : ListView.builder(
                          controller: sc, itemCount: list.length,
                          itemBuilder: (_, i) {
                            final h = list[i];
                            final open = d0(h['uninspected']);
                            return ListTile(
                              selected: h['heatNo'] == widget.current,
                              leading: const Icon(Icons.local_fire_department_rounded, color: Colors.deepOrange),
                              title: Text(h['heatNo'].toString(), style: const TextStyle(fontWeight: FontWeight.w800)),
                              subtitle: Text('${date(h['producedOn'])} · ${num0(h['produced'])} made${d0(h['rejected']) > 0 ? ' · ${num0(h['rejected'])} rej.' : ''}'),
                              trailing: open > 0 ? Pill('${num0(open)} to inspect', color: warn) : Text('done', style: TextStyle(color: context.cs.onSurfaceVariant, fontSize: 12)),
                              onTap: () => Navigator.pop(context, h),
                            );
                          },
                        ),
        ),
      ]),
    );
  }
}
