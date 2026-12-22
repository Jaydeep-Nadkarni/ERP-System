import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/charts.dart';
import '../widgets/common.dart';

/// Compare any two periods (months, weeks, years or custom dates) — same engine as the web Compare page.
class CompareScreen extends StatefulWidget {
  const CompareScreen({super.key});
  @override
  State<CompareScreen> createState() => _CompareScreenState();
}

class _P {
  final DateTime from, to;
  const _P(this.from, this.to);
}

DateTime _d(int y, int m, int d) => DateTime(y, m, d);
DateTime get _today { final n = DateTime.now(); return DateTime(n.year, n.month, n.day); }
DateTime _monthEnd(DateTime m) => DateTime(m.year, m.month + 1, 0);
_P _month(DateTime m) => _P(_d(m.year, m.month, 1), _monthEnd(m).isAfter(_today) ? _today : _monthEnd(m));
DateTime _fyStart(DateTime d) => d.month >= 4 ? _d(d.year, 4, 1) : _d(d.year - 1, 4, 1);

final _quick = <String, (_P, _P) Function()>{
  'This month vs last': () {
    final t = _today;
    final b = _P(_d(t.year, t.month, 1), t);
    final lastStart = _d(t.year, t.month - 1, 1);
    final lastSame = DateTime(lastStart.year, lastStart.month, t.day.clamp(1, _monthEnd(lastStart).day));
    return (_P(lastStart, lastSame), b);
  },
  'Last month vs month before': () {
    final t = _today;
    return (_month(_d(t.year, t.month - 2, 1)), _month(_d(t.year, t.month - 1, 1)));
  },
  'This week vs last': () {
    final t = _today;
    final mon = t.subtract(Duration(days: t.weekday - 1));
    return (_P(mon.subtract(const Duration(days: 7)), t.subtract(const Duration(days: 7))), _P(mon, t));
  },
  'Last 30 days vs 30 before': () {
    final t = _today;
    return (_P(t.subtract(const Duration(days: 59)), t.subtract(const Duration(days: 30))), _P(t.subtract(const Duration(days: 29)), t));
  },
  'This FY vs last FY (to date)': () {
    final t = _today;
    final s = _fyStart(t);
    final ls = _d(s.year - 1, 4, 1);
    return (_P(ls, DateTime(t.year - 1, t.month, t.day)), _P(s, t));
  },
  'Same month last year': () {
    final t = _today;
    final b = _P(_d(t.year, t.month, 1), t);
    return (_P(_d(t.year - 1, t.month, 1), DateTime(t.year - 1, t.month, t.day)), b);
  },
};

class _CompareScreenState extends State<CompareScreen> {
  late _P a, b;
  String quick = 'Last month vs month before';
  String? group;

  @override
  void initState() {
    super.initState();
    _apply(quick);
  }

  void _apply(String q) {
    final r = _quick[q]!();
    quick = q;
    a = r.$1;
    b = r.$2;
  }

  Future<void> _pick(bool isA) async {
    final cur = isA ? a : b;
    final r = await showDateRangePicker(
      context: context, firstDate: DateTime(2018), lastDate: _today,
      initialDateRange: DateTimeRange(start: cur.from, end: cur.to),
      helpText: isA ? 'Period A' : 'Period B',
    );
    if (r == null) return;
    setState(() { quick = ''; if (isA) { a = _P(r.start, r.end); } else { b = _P(r.start, r.end); } });
  }

  Future<void> _pickMonth(bool isA) async {
    final now = _today;
    final months = [for (var i = 0; i < 36; i++) _d(now.year, now.month - i, 1)];
    final m = await showModalBottomSheet<DateTime>(
      context: context, useSafeArea: true,
      builder: (c) => ListView(children: [
        Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text('Whole month for period ${isA ? 'A' : 'B'}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
        for (final m in months) ListTile(title: Text(DateFormat('MMMM yyyy').format(m)), onTap: () => Navigator.pop(c, m)),
      ]),
    );
    if (m == null) return;
    setState(() { quick = ''; if (isA) { a = _month(m); } else { b = _month(m); } });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Compare periods')),
        body: ListView(padding: const EdgeInsets.only(bottom: 32), children: [
          SizedBox(
            height: 44,
            child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), children: [
              for (final q in _quick.keys)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(label: Text(q), showCheckmark: false, selected: quick == q, onSelected: (_) => setState(() => _apply(q))),
                ),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: Row(children: [
              Expanded(child: _periodCard('A', a, const Color(0xFF94A3B8), () => _pick(true), () => _pickMonth(true))),
              Padding(padding: const EdgeInsets.symmetric(horizontal: 6), child: IconButton.filledTonal(
                tooltip: 'Swap', icon: const Icon(Icons.swap_horiz_rounded),
                onPressed: () => setState(() { final t = a; a = b; b = t; quick = ''; }),
              )),
              Expanded(child: _periodCard('B', b, context.cs.primary, () => _pick(false), () => _pickMonth(false))),
            ]),
          ),
          AsyncView(
            reloadKey: '${iso(a.from)}${iso(a.to)}${iso(b.from)}${iso(b.to)}',
            load: () => Api.i.get('/analytics/compare', {'aFrom': iso(a.from), 'aTo': iso(a.to), 'bFrom': iso(b.from), 'bTo': iso(b.to)}),
            builder: (context, d, _) => _Result(d: d as Map, group: group, onGroup: (g) => setState(() => group = g)),
          ),
        ]),
      );

  Widget _periodCard(String tag, _P p, Color c, VoidCallback onRange, VoidCallback onMonth) => Card(
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onRange,
          onLongPress: onMonth,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Container(width: 10, height: 10, decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
                const SizedBox(width: 6),
                Text('Period $tag', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: context.cs.onSurfaceVariant)),
                const Spacer(),
                InkWell(onTap: onMonth, child: Icon(Icons.calendar_month_outlined, size: 18, color: context.cs.onSurfaceVariant)),
              ]),
              const SizedBox(height: 4),
              Text(shortDate(p.from), style: const TextStyle(fontWeight: FontWeight.w800)),
              Text('to ${shortDate(p.to)}', style: const TextStyle(fontSize: 12.5)),
              Text('${p.to.difference(p.from).inDays + 1} days', style: TextStyle(fontSize: 11, color: context.cs.onSurfaceVariant)),
            ]),
          ),
        ),
      );
}

class _Result extends StatelessWidget {
  final Map d;
  final String? group;
  final ValueChanged<String?> onGroup;
  const _Result({required this.d, required this.group, required this.onGroup});

  String _fmt(dynamic v, Map m) {
    if (v == null) return '—';
    final unit = m['unit']?.toString() ?? '';
    final dp = (m['dp'] as int?) ?? 0;
    if (unit == '₹') return compact(v, '₹');
    if (unit == '%') return pct(v, dp);
    return '${num0(v, dp)}${unit.isEmpty ? '' : ' $unit'}';
  }

  @override
  Widget build(BuildContext context) {
    final metrics = (d['metrics'] as List).cast<Map>();
    final groups = <String>{for (final m in metrics) m['group'].toString()}.toList();
    final shown = metrics.where((m) => group == null || m['group'] == group).toList();
    final findings = (d['findings'] as List).cast<Map>();
    final overlay = d['overlay'] as Map;
    final breakdowns = (d['breakdowns'] as Map).entries.toList();
    final aLabel = d['a']['label'], bLabel = d['b']['label'];
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (d['sameLength'] == false)
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: info.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(12)),
            child: Text('The periods have different lengths (${d['a']['days']} vs ${d['b']['days']} days) — per-day rates are shown so the comparison is fair.', style: const TextStyle(fontSize: 12.5)),
          ),
        if (findings.isNotEmpty)
          SectionCard(
            title: 'What changed', icon: Icons.lightbulb_outline_rounded,
            child: Column(children: [
              for (final f in findings)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 5),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Icon(f['tone'] == 'good' ? Icons.trending_up_rounded : f['tone'] == 'bad' ? Icons.trending_down_rounded : Icons.info_outline_rounded,
                        size: 18, color: f['tone'] == 'good' ? good : f['tone'] == 'bad' ? bad : info),
                    const SizedBox(width: 8),
                    Expanded(child: Text(f['text'].toString(), style: const TextStyle(fontSize: 13.5))),
                  ]),
                ),
            ]),
          ),
        const SizedBox(height: 14),
        SizedBox(
          height: 40,
          child: ListView(scrollDirection: Axis.horizontal, children: [
            Padding(padding: const EdgeInsets.only(right: 6), child: ChoiceChip(label: const Text('All'), showCheckmark: false, selected: group == null, onSelected: (_) => onGroup(null))),
            for (final g in groups) Padding(padding: const EdgeInsets.only(right: 6), child: ChoiceChip(label: Text(g), showCheckmark: false, selected: group == g, onSelected: (_) => onGroup(g))),
          ]),
        ),
        const SizedBox(height: 8),
        for (final m in shown) _metric(context, m),
        const SizedBox(height: 14),
        SectionCard(
          title: 'Side by side', subtitle: 'Production (kg) — A vs B by ${overlay['granularity']}',
          child: TrendChart(
            data: overlay['rows'] as List, xKey: 'label', unit: 'kg',
            series: [const Series('productionA', 'A', color: Color(0xFF94A3B8)), Series('productionB', 'B', color: context.cs.primary)],
          ),
        ),
        const SizedBox(height: 14),
        SectionCard(
          title: 'Side by side', subtitle: 'Dispatch (kg)',
          child: TrendChart(
            data: overlay['rows'] as List, xKey: 'label', unit: 'kg',
            series: [const Series('dispatchA', 'A', color: Color(0xFF94A3B8)), Series('dispatchB', 'B', color: context.cs.primary)],
          ),
        ),
        for (final e in breakdowns)
          if (((e.value as Map)['rows'] as List).isNotEmpty) ...[
            const SizedBox(height: 14),
            _Breakdown(b: e.value as Map, aLabel: '$aLabel', bLabel: '$bLabel'),
          ],
      ]),
    );
  }

  Widget _metric(BuildContext context, Map m) {
    final dp = toD(m['deltaPct']);
    final goodWhen = m['goodWhen']?.toString() ?? 'up';
    final better = dp == null || dp == 0 ? null : (goodWhen == 'down' ? dp < 0 : dp > 0);
    final col = better == null || goodWhen == 'neutral' ? context.cs.onSurfaceVariant : (better ? good : bad);
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(m['label'].toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5)),
              const SizedBox(height: 3),
              Row(children: [
                Text(_fmt(m['a'], m), style: TextStyle(fontSize: 12.5, color: context.cs.onSurfaceVariant)),
                Icon(Icons.arrow_right_alt_rounded, size: 18, color: context.cs.onSurfaceVariant),
                Text(_fmt(m['b'], m), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              ]),
            ]),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
            decoration: BoxDecoration(color: col.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              if (dp != null && dp != 0) Icon(dp > 0 ? Icons.arrow_upward_rounded : Icons.arrow_downward_rounded, size: 13, color: col),
              Text(dp == null ? (m['delta'] == null ? '—' : 'new') : '${dp.abs().toStringAsFixed(1)}%', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: col)),
            ]),
          ),
        ]),
      ),
    );
  }
}

class _Breakdown extends StatefulWidget {
  final Map b;
  final String aLabel, bLabel;
  const _Breakdown({required this.b, required this.aLabel, required this.bLabel});
  @override
  State<_Breakdown> createState() => _BreakdownState();
}

class _BreakdownState extends State<_Breakdown> {
  bool all = false;
  @override
  Widget build(BuildContext context) {
    final rows = (widget.b['rows'] as List).cast<Map>();
    final unit = widget.b['unit']?.toString() ?? '';
    final goodWhen = widget.b['goodWhen']?.toString() ?? 'up';
    String f(dynamic v) => unit == '₹' ? compact(v, '₹') : '${num0(v)}${unit.isEmpty ? '' : ' $unit'}';
    final shown = all ? rows : rows.take(6).toList();
    return SectionCard(
      title: widget.b['title'].toString(), subtitle: 'A → B, biggest changes first', padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
      child: Column(children: [
        for (final r in shown)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(children: [
              Expanded(child: Text(r['label'].toString(), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13))),
              Text('${f(r['a'])} → ', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
              Text(f(r['b']), style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
              const SizedBox(width: 8),
              SizedBox(
                width: 58,
                child: Builder(builder: (_) {
                  final dl = d0(r['delta']);
                  final better = dl == 0 ? null : (goodWhen == 'down' ? dl < 0 : dl > 0);
                  return Text(dl == 0 ? '—' : '${dl > 0 ? '+' : ''}${unit == '₹' ? compact(dl, '₹') : num0(dl)}', textAlign: TextAlign.right,
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: better == null ? null : (better ? good : bad)));
                }),
              ),
            ]),
          ),
        if (rows.length > 6) TextButton(onPressed: () => setState(() => all = !all), child: Text(all ? 'Show less' : 'Show all ${rows.length}')),
      ]),
    );
  }
}
