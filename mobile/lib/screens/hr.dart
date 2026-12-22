import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:printing/printing.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/auth.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../widgets/charts.dart';
import '../widgets/common.dart';

const catLabel = {'OFFICE_STAFF': 'Office staff', 'WORKER': 'Worker', 'CONTRACT': 'Contract'};
const catColor = {'OFFICE_STAFF': Color(0xFF8B5CF6), 'WORKER': info, 'CONTRACT': warn};

class HrScreen extends StatelessWidget {
  const HrScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final a = context.watch<Auth>();
    final tabs = <(String, Widget)>[
      if (a.can('hr.attendance.manage')) ('Labour attendance', const _Attendance(group: 'labour')),
      if (a.can('hr.attendance.manage')) ('Staff attendance', const _Attendance(group: 'staff')),
      ('Office staff', const _Staff()),
      if (a.can('hr.attendance.manage', 'hr.salary.view')) ('Monthly muster', const _Muster()),
      if (a.can('hr.salary.view')) ('Salary slips', const _Slips()),
      if (a.can('hr.salary.view')) ('Labour cost', const _LabourCost()),
    ];
    return DefaultTabController(
      length: tabs.length,
      child: Scaffold(
        appBar: AppBar(title: const Text('HR'), bottom: TabBar(isScrollable: true, tabAlignment: TabAlignment.start, tabs: [for (final t in tabs) Tab(text: t.$1)])),
        body: TabBarView(children: [for (final t in tabs) t.$2]),
      ),
    );
  }
}

class MonthBar extends StatelessWidget {
  final DateTime month;
  final ValueChanged<DateTime> onChanged;
  const MonthBar({super.key, required this.month, required this.onChanged});
  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final isLast = month.year == now.year && month.month == now.month;
    return Row(children: [
      IconButton(onPressed: () => onChanged(DateTime(month.year, month.month - 1)), icon: const Icon(Icons.chevron_left)),
      Expanded(child: Text(DateFormat('MMMM yyyy').format(month), textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800))),
      IconButton(onPressed: isLast ? null : () => onChanged(DateTime(month.year, month.month + 1)), icon: const Icon(Icons.chevron_right)),
    ]);
  }
}

String ym(DateTime d) => DateFormat('yyyy-MM').format(d);

// ───────────────────────── office staff ─────────────────────────

class _Staff extends StatefulWidget {
  const _Staff();
  @override
  State<_Staff> createState() => _StaffState();
}

class _StaffState extends State<_Staff> {
  int k = 0;
  @override
  Widget build(BuildContext context) {
    final a = context.watch<Auth>();
    final canSalary = a.can('hr.salary.view');
    return Scaffold(
      floatingActionButton: a.can('hr.manage')
          ? FloatingActionButton.extended(heroTag: 'staff-fab', icon: const Icon(Icons.person_add_alt_1), label: const Text('Add staff'), onPressed: () => _edit(null))
          : null,
      body: AsyncView(
        reloadKey: k,
        load: () => Api.i.get('/hr/staff'),
        builder: (context, d, reload) {
          final rows = (d as List).cast<Map>();
          final active = rows.where((r) => r['status'] == 'ACTIVE');
          double sum(String key) => active.fold(0, (s, r) => s + d0(r['salary']?[key]));
          return RefreshIndicator(
            onRefresh: reload,
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 12, 16, 100), children: [
              KpiGrid(children: [
                KpiCard(label: 'Office staff', value: '${active.length}', accent: true, icon: Icons.badge_rounded, sub: '${rows.length - active.length} inactive'),
                if (canSalary) KpiCard(label: 'Monthly CTC', value: compact(sum('ctc'), '₹'), icon: Icons.currency_rupee_rounded, sub: 'gross ${compact(sum('gross'), '₹')}'),
              ]),
              const SizedBox(height: 12),
              if (rows.isEmpty) const EmptyView(title: 'No office staff yet', message: 'Add white-collar staff with their monthly salary.'),
              for (var i = 0; i < rows.length; i++)
                Appear(
                  index: i,
                  child: Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: ListTile(
                        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                        onTap: a.can('hr.manage') ? () => _edit(rows[i]) : null,
                        leading: CircleAvatar(backgroundColor: const Color(0xFF8B5CF6).withValues(alpha: 0.15), child: Text(rows[i]['name'].toString()[0], style: const TextStyle(color: Color(0xFF8B5CF6), fontWeight: FontWeight.w800))),
                        title: Text(rows[i]['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text('${rows[i]['designation'] ?? ''}${rows[i]['department']?['name'] != null ? ' · ${rows[i]['department']['name']}' : ''}\n${rows[i]['employeeCode']} · joined ${date(rows[i]['joiningDate'])}'),
                        isThreeLine: true,
                        trailing: rows[i]['salary'] == null
                            ? StatusPill(rows[i]['status'])
                            : Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                                Text(inr(rows[i]['salary']['ctc']), style: const TextStyle(fontWeight: FontWeight.w800)),
                                Text('CTC / month', style: TextStyle(fontSize: 10.5, color: context.cs.onSurfaceVariant)),
                              ]),
                      ),
                    ),
                  ),
                ),
            ]),
          );
        },
      ),
    );
  }

  Future<void> _edit(Map? row) async {
    final ok = await showModalBottomSheet<bool>(context: context, isScrollControlled: true, useSafeArea: true, builder: (_) => _StaffForm(row: row));
    if (ok == true) setState(() => k++);
  }
}

class _StaffForm extends StatefulWidget {
  final Map? row;
  const _StaffForm({this.row});
  @override
  State<_StaffForm> createState() => _StaffFormState();
}

class _StaffFormState extends State<_StaffForm> {
  late final name = TextEditingController(text: widget.row?['name']?.toString() ?? '');
  late final desig = TextEditingController(text: widget.row?['designation']?.toString() ?? '');
  late final phone = TextEditingController(text: widget.row?['phone']?.toString() ?? '');
  late final basic = TextEditingController(text: _s('basic'));
  late final hra = TextEditingController(text: _s('hra'));
  late final conv = TextEditingController(text: _s('conveyance'));
  late final other = TextEditingController(text: _s('otherAllowance'));
  late DateTime joining = toDate(widget.row?['joiningDate']) ?? DateTime.now();
  DateTime effective = DateTime(DateTime.now().year, DateTime.now().month, 1);
  late bool pf = widget.row?['pfApplicable'] ?? true;
  late bool esi = widget.row?['esiApplicable'] ?? false;
  late String status = widget.row?['status']?.toString() ?? 'ACTIVE';
  bool busy = false;

  String _s(String k) { final v = widget.row?['salary']?[k]; return v == null || d0(v) == 0 ? '' : num0(v, 2).replaceAll(',', ''); }

  @override
  Widget build(BuildContext context) {
    final canSalary = context.read<Auth>().can('hr.salary.view');
    final gross = d0(basic.text) + d0(hra.text) + d0(conv.text) + d0(other.text);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(widget.row == null ? 'Add office staff' : 'Edit ${widget.row!['name']}', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          Text('A pay change is saved from the effective date — history is kept.', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
          const SizedBox(height: 14),
          TextField(controller: name, decoration: const InputDecoration(labelText: 'Name *')),
          const SizedBox(height: 10),
          TextField(controller: desig, decoration: const InputDecoration(labelText: 'Designation', hintText: 'Accountant, Supervisor…')),
          const SizedBox(height: 10),
          TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone')),
          const SizedBox(height: 10),
          DateField(label: 'Joining date', value: joining, onChanged: (d) => setState(() => joining = d)),
          const SizedBox(height: 6),
          Wrap(spacing: 6, children: [
            for (final s in ['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED']) ChoiceChip(label: Text(titleCase(s)), selected: status == s, onSelected: (_) => setState(() => status = s)),
          ]),
          SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('PF applicable'), value: pf, onChanged: (v) => setState(() => pf = v)),
          SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('ESI applicable'), value: esi, onChanged: (v) => setState(() => esi = v)),
          if (canSalary) ...[
            const Divider(height: 24),
            const Text('Monthly salary (₹)', style: TextStyle(fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            Row(children: [
              Expanded(child: TextField(controller: basic, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Basic'), onChanged: (_) => setState(() {}))),
              const SizedBox(width: 10),
              Expanded(child: TextField(controller: hra, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'HRA'), onChanged: (_) => setState(() {}))),
            ]),
            const SizedBox(height: 10),
            Row(children: [
              Expanded(child: TextField(controller: conv, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Conveyance'), onChanged: (_) => setState(() {}))),
              const SizedBox(width: 10),
              Expanded(child: TextField(controller: other, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Other'), onChanged: (_) => setState(() {}))),
            ]),
            const SizedBox(height: 10),
            DateField(label: 'Pay effective from', value: effective, onChanged: (d) => setState(() => effective = d)),
            const SizedBox(height: 8),
            InfoRow('Monthly gross', inr(gross), bold: true),
            InfoRow('Annual gross', inr(gross * 12)),
          ],
          const SizedBox(height: 16),
          FilledButton(
            onPressed: name.text.trim().length < 2 || busy ? null : () async {
              setState(() => busy = true);
              final body = {
                'name': name.text.trim(), 'designation': desig.text.trim(), 'phone': phone.text.trim(), 'status': status,
                'joiningDate': iso(joining), 'pfApplicable': pf, 'esiApplicable': esi,
                if (canSalary && basic.text.trim().isNotEmpty) ...{'basic': basic.text.trim(), 'hra': hra.text.trim(), 'conveyance': conv.text.trim(), 'otherAllowance': other.text.trim(), 'effectiveFrom': iso(effective)},
              };
              try {
                if (widget.row == null) {
                  await Api.i.post('/hr/staff', body);
                } else {
                  await Api.i.put('/hr/staff/${widget.row!['id']}', body);
                }
                if (context.mounted) { toast(context, 'Saved'); Navigator.pop(context, true); }
              } catch (e) {
                if (context.mounted) toast(context, errorText(e), error: true);
              }
              if (mounted) setState(() => busy = false);
            },
            child: busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Text('Save'),
          ),
        ]),
      ),
    );
  }
}

// ───────────────────────── monthly muster ─────────────────────────

class _Muster extends StatefulWidget {
  const _Muster();
  @override
  State<_Muster> createState() => _MusterState();
}

class _MusterState extends State<_Muster> {
  DateTime month = DateTime(DateTime.now().year, DateTime.now().month);
  int k = 0;
  final edits = <int, Map<String, String>>{};
  bool busy = false;
  String group = '';

  String _v(Map r, String key) => edits[r['employeeId']]?[key] ?? (r[key] == null ? '' : num0(r[key], 2).replaceAll(',', ''));
  void _set(Map r, String key, String v) => setState(() => (edits[r['employeeId'] as int] ??= {})[key] = v);

  @override
  Widget build(BuildContext context) => Scaffold(
        floatingActionButton: edits.isEmpty
            ? null
            : FloatingActionButton.extended(
                heroTag: 'muster-fab', icon: busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.save_rounded),
                label: Text('Save ${edits.length}'),
                onPressed: busy ? null : _save,
              ),
        body: AsyncView(
          reloadKey: '${ym(month)}$k',
          load: () => Api.i.get('/hr/muster', {'month': ym(month)}),
          builder: (context, d, reload) {
            final rows = (d['rows'] as List).cast<Map>().where((r) => group == '' || (group == 'staff') == (r['category'] == 'OFFICE_STAFF')).toList();
            return ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 100), children: [
              MonthBar(month: month, onChanged: (m) => setState(() { month = m; edits.clear(); })),
              SegmentedButton<String>(
                segments: const [ButtonSegment(value: '', label: Text('Everyone')), ButtonSegment(value: 'labour', label: Text('Labour')), ButtonSegment(value: 'staff', label: Text('Office staff'))],
                selected: {group}, showSelectedIcon: false,
                onSelectionChanged: (v) => setState(() => group = v.first),
              ),
              const SizedBox(height: 8),
              Text('Days, OT, output and incentive per person. Blank days = full month for staff / ${d['standardDays']} assumed days for workers.',
                  style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
              const SizedBox(height: 10),
              for (final r in rows)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    color: edits.containsKey(r['employeeId']) ? warn.withValues(alpha: 0.08) : null,
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Expanded(child: Text(r['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700))),
                          Pill(catLabel[r['category']] ?? '', color: catColor[r['category']] ?? info),
                        ]),
                        Text('${r['designation'] ?? ''}${r['attendance'] != null ? ' · attendance ${r['attendance']['present']} d' : ''}', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
                        const SizedBox(height: 8),
                        Row(children: [
                          _num(r, 'daysWorked', 'Days'),
                          const SizedBox(width: 6),
                          _num(r, 'otHours', 'OT h'),
                          const SizedBox(width: 6),
                          if (r['category'] == 'CONTRACT') ...[_num(r, 'outputQty', 'Output'), const SizedBox(width: 6)],
                          _num(r, 'incentive', '₹ Incentive'),
                        ]),
                      ]),
                    ),
                  ),
                ),
            ]);
          },
        ),
      );

  Widget _num(Map r, String key, String label) => Expanded(
        child: TextFormField(
          key: ValueKey('${ym(month)}-${r['employeeId']}-$key-$k'),
          initialValue: _v(r, key),
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: label, isDense: true, contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10)),
          onChanged: (v) => _set(r, key, v),
        ),
      );

  Future<void> _save() async {
    setState(() => busy = true);
    try {
      await Api.i.post('/hr/muster', {
        'month': ym(month),
        'rows': [for (final e in edits.entries) {'employeeId': e.key, ...e.value}],
      });
      edits.clear();
      k++;
      if (mounted) toast(context, 'Muster saved — labour cost updated');
    } catch (e) {
      if (mounted) toast(context, errorText(e), error: true);
    }
    if (mounted) setState(() => busy = false);
  }
}

// ───────────────────────── daily attendance (separate sheets: labour / office staff) ─────────────────────────

const _attStatus = {'PRESENT': 'Present', 'HALF_DAY': 'Half day', 'ABSENT': 'Absent', 'LEAVE': 'Leave'};
const _attColor = {'PRESENT': good, 'HALF_DAY': warn, 'ABSENT': bad, 'LEAVE': info};

class _Attendance extends StatefulWidget {
  final String group; // labour | staff
  const _Attendance({required this.group});
  @override
  State<_Attendance> createState() => _AttendanceState();
}

class _AttendanceState extends State<_Attendance> with AutomaticKeepAliveClientMixin {
  DateTime day = DateTime.now();
  int k = 0;
  final edits = <int, Map<String, dynamic>>{};
  bool busy = false;
  double std = 10;

  @override
  bool get wantKeepAlive => true;

  dynamic _v(Map r, String key) => edits[r['employeeId']]?.containsKey(key) == true ? edits[r['employeeId']]![key] : r[key];
  void _set(Map r, Map<String, dynamic> patch) => setState(() => (edits[r['employeeId'] as int] ??= {}).addAll(patch));
  double _hoursFor(String s) => s == 'PRESENT' ? std : s == 'HALF_DAY' ? std / 2 : 0;
  String _fmt(dynamic v) => v == null || v == '' ? '' : (d0(v) == d0(v).roundToDouble() ? d0(v).toInt().toString() : d0(v).toString());

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final staff = widget.group == 'staff';
    return Scaffold(
      floatingActionButton: edits.isEmpty
          ? null
          : FloatingActionButton.extended(
              heroTag: 'att-fab-${widget.group}', icon: busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.save_rounded),
              label: Text('Save ${edits.length}'),
              onPressed: busy ? null : _save,
            ),
      body: AsyncView(
        reloadKey: '${iso(day)}-$k',
        load: () => Api.i.get('/hr/attendance/sheet', {'date': iso(day), 'group': widget.group}),
        builder: (context, d, reload) {
          std = d0(d['standardHours']) > 0 ? d0(d['standardHours']) : 10;
          final rows = (d['rows'] as List).cast<Map>();
          final marked = rows.where((r) => _v(r, 'status') != null).length;
          return ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 100), children: [
            DateField(label: staff ? 'Office staff attendance — date' : 'Labour attendance — date', value: day, last: DateTime.now(), onChanged: (x) {
              if (edits.isNotEmpty) toast(context, 'Unsaved changes discarded');
              setState(() { day = x; edits.clear(); });
            }),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(child: Text('$marked of ${rows.length} marked · shift $std h (half day ${std / 2} h)', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant))),
              TextButton.icon(
                icon: const Icon(Icons.done_all_rounded, size: 18), label: const Text('All present'),
                onPressed: () { for (final r in rows) { if (_v(r, 'status') == null) _set(r, {'status': 'PRESENT', 'hoursWorked': std}); } },
              ),
            ]),
            if (rows.isEmpty) EmptyView(title: staff ? 'No active office staff' : 'No active workers', icon: Icons.people_outline),
            for (final r in rows)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Card(
                  color: edits.containsKey(r['employeeId']) ? warn.withValues(alpha: 0.08) : null,
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(child: Text(r['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700))),
                        Text(r['employeeCode']?.toString() ?? '', style: TextStyle(fontSize: 11, color: context.cs.onSurfaceVariant)),
                      ]),
                      Text([r['designation'], if (!staff) r['reportType']].whereType<Object>().join(' · '), style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
                      const SizedBox(height: 8),
                      Wrap(spacing: 6, runSpacing: 6, children: [
                        for (final s in _attStatus.keys)
                          ChoiceChip(
                            visualDensity: VisualDensity.compact,
                            label: Text(_attStatus[s]!, style: const TextStyle(fontSize: 12)),
                            selected: _v(r, 'status') == s,
                            selectedColor: _attColor[s]!.withValues(alpha: 0.25),
                            onSelected: (_) => _set(r, {'status': s, 'hoursWorked': _hoursFor(s)}),
                          ),
                      ]),
                      const SizedBox(height: 8),
                      Row(children: [
                        _field(r, 'hoursWorked', 'Hours', hint: '$std'),
                        const SizedBox(width: 6),
                        _field(r, 'otHours', 'OT hrs'),
                        if (!staff && (r['reportType']?.toString() ?? '').startsWith('contract')) ...[const SizedBox(width: 6), _field(r, 'outputQty', 'Output')],
                      ]),
                    ]),
                  ),
                ),
              ),
          ]);
        },
      ),
    );
  }

  Widget _field(Map r, String key, String label, {String? hint}) => Expanded(
        child: TextFormField(
          key: ValueKey('${iso(day)}-${r['employeeId']}-$key-$k-${_fmt(_v(r, key))}'),
          initialValue: _fmt(_v(r, key)),
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: label, hintText: hint, isDense: true, contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10)),
          onChanged: (v) => (edits[r['employeeId'] as int] ??= {})[key] = v,
          onEditingComplete: () => setState(() {}),
        ),
      );

  Future<void> _save() async {
    final d = await Api.i.get('/hr/attendance/sheet', {'date': iso(day), 'group': widget.group});
    final byId = {for (final r in (d['rows'] as List)) r['employeeId'] as int: r as Map};
    final rows = <Map<String, dynamic>>[];
    edits.forEach((id, e) {
      final base = byId[id] ?? {};
      final status = e['status'] ?? base['status'];
      if (status == null) return;
      rows.add({
        'employeeId': id, 'status': status,
        'hoursWorked': (e['hoursWorked'] ?? base['hoursWorked'])?.toString(),
        'otHours': (e['otHours'] ?? base['otHours'])?.toString(),
        'outputQty': (e['outputQty'] ?? base['outputQty'])?.toString(),
      });
    });
    if (!mounted) return;
    if (rows.isEmpty) { toast(context, 'Choose Present / Absent for at least one person', error: true); return; }
    setState(() => busy = true);
    try {
      final r = await Api.i.post('/hr/attendance', {'date': iso(day), 'rows': rows});
      edits.clear();
      k++;
      if (mounted) toast(context, 'Attendance saved for ${r['saved'] ?? rows.length}');
    } catch (e) {
      if (mounted) toast(context, errorText(e), error: true);
    }
    if (mounted) setState(() => busy = false);
  }
}

// ───────────────────────── salary slips ─────────────────────────

class _Slips extends StatefulWidget {
  const _Slips();
  @override
  State<_Slips> createState() => _SlipsState();
}

class _SlipsState extends State<_Slips> {
  DateTime month = DateTime(DateTime.now().year, DateTime.now().month - 1);
  String cat = '';
  Object? busy;

  Future<void> _open(Map<String, dynamic> q, String name) async {
    setState(() => busy = q['employeeId'] ?? 'all');
    try {
      final b = await Api.i.bytes('/hr/salary-slips/pdf', {'month': ym(month), ...q});
      await Printing.layoutPdf(name: name, onLayout: (_) async => b);
    } catch (e) {
      if (mounted) toast(context, errorText(e), error: true);
    }
    if (mounted) setState(() => busy = null);
  }

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 32), children: [
        MonthBar(month: month, onChanged: (m) => setState(() => month = m)),
        SegmentedButton<String>(
          segments: const [ButtonSegment(value: '', label: Text('All')), ButtonSegment(value: 'OFFICE_STAFF', label: Text('Staff')), ButtonSegment(value: 'WORKER', label: Text('Workers')), ButtonSegment(value: 'CONTRACT', label: Text('Contract'))],
          selected: {cat}, showSelectedIcon: false,
          onSelectionChanged: (v) => setState(() => cat = v.first),
        ),
        const SizedBox(height: 10),
        AsyncView(
          reloadKey: '${ym(month)}$cat',
          load: () => Api.i.get('/hr/salary-slips', {'month': ym(month), 'category': cat}),
          builder: (context, d, _) {
            final slips = (d['slips'] as List).cast<Map>();
            final drafts = slips.where((s) => s['draft'] == true).length;
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              KpiGrid(children: [
                KpiCard(label: 'Slips', value: num0(slips.length), icon: Icons.description_outlined),
                KpiCard(label: 'Net pay', value: inr(slips.fold<double>(0, (a, s) => a + d0(s['net']))), icon: Icons.currency_rupee_rounded),
              ]),
              if (drafts > 0)
                Padding(padding: const EdgeInsets.only(top: 8), child: Pill('$drafts draft — complete the monthly muster', color: warn, icon: Icons.warning_amber_rounded)),
              const SizedBox(height: 10),
              FilledButton.icon(
                icon: busy == 'all' ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.picture_as_pdf_rounded),
                label: Text('All ${slips.length} slips (PDF)'),
                onPressed: slips.isEmpty || busy != null ? null : () => _open({'category': cat}, 'Salary slips ${ym(month)}'),
              ),
              const SizedBox(height: 10),
              for (final s in slips)
                Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text(s['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text('${s['designation'] ?? ''} · ${s['category'] ?? ''}\nGross ${inr(s['gross'])} · Ded. ${inr(s['totalDeductions'])}${s['draft'] == true ? ' · DRAFT' : ''}'),
                    isThreeLine: true,
                    trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                      Text(inr(s['net']), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                      Text('net', style: TextStyle(fontSize: 11, color: context.cs.onSurfaceVariant)),
                    ]),
                    leading: busy == s['employeeId'] ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2)) : Icon(Icons.picture_as_pdf_outlined, color: s['draft'] == true ? warn : good),
                    onTap: busy != null ? null : () => _open({'employeeId': s['employeeId']}, 'Salary slip ${s['employeeCode']} ${ym(month)}'),
                  ),
                ),
            ]);
          },
        ),
      ]);
}

// ───────────────────────── labour cost ─────────────────────────

class _LabourCost extends StatefulWidget {
  const _LabourCost();
  @override
  State<_LabourCost> createState() => _LabourCostState();
}

class _LabourCostState extends State<_LabourCost> {
  DateTime month = DateTime(DateTime.now().year, DateTime.now().month);
  String? cat;
  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 32), children: [
        MonthBar(month: month, onChanged: (m) => setState(() => month = m)),
        AsyncView(
          reloadKey: ym(month),
          load: () => Future.wait([Api.i.get('/hr/labour-cost', {'month': ym(month)}), Api.i.get('/hr/labour-cost/trend', {'year': month.year})]),
          builder: (context, both, _) {
            final d = both[0] as Map;
            final trend = both[1] as List;
            final t = d['totals'] as Map;
            final byCat = (d['byCategory'] as List).cast<Map>();
            Map c(String k) => byCat.firstWhere((x) => x['category'] == k, orElse: () => {});
            final rows = (d['rows'] as List).cast<Map>().where((r) => cat == null || r['category'] == cat).toList()..sort((a, b) => d0(b['cost']).compareTo(d0(a['cost'])));
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if ((d['notes'] as List).isNotEmpty)
                Container(
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: warn.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)),
                  child: Text('Estimate: ${(d['notes'] as List).join(' ')}', style: const TextStyle(fontSize: 12.5)),
                ),
              KpiGrid(children: [
                KpiCard(label: 'Total labour cost', value: compact(t['cost'], '₹'), accent: true, icon: Icons.groups_rounded, sub: '${t['headcount']} people'),
                KpiCard(label: 'Cost per kg', value: t['costPerKg'] == null ? '—' : '₹${num0(t['costPerKg'], 2)}', icon: Icons.scale_rounded, sub: '${num0(t['goodKg'])} kg good castings'),
                KpiCard(label: 'Office staff', value: compact(c('OFFICE_STAFF')['cost'], '₹'), icon: Icons.badge_rounded, sub: '${c('OFFICE_STAFF')['headcount'] ?? 0} people'),
                KpiCard(label: 'Workers + contract', value: compact(d0(c('WORKER')['cost']) + d0(c('CONTRACT')['cost']), '₹'), icon: Icons.engineering_rounded,
                    sub: 'PF ${compact(t['employerPf'], '₹')} · ESI ${compact(t['employerEsi'], '₹')}'),
              ]),
              const SizedBox(height: 14),
              SectionCard(title: 'Split', child: Donut(data: byCat, label: (r) => r['label'].toString(), value: (r) => d0(r['cost']), unit: '₹')),
              const SizedBox(height: 14),
              SectionCard(
                title: 'By month · ${month.year}', subtitle: '₹',
                child: TrendChart(data: trend, unit: '₹', xLabel: (x) => DateFormat('MMM').format(DateTime.parse('$x-01')), xKey: 'month',
                    series: const [Series('OFFICE_STAFF', 'Office staff', bar: true), Series('WORKER', 'Workers', bar: true), Series('CONTRACT', 'Contract', bar: true)]),
              ),
              const SizedBox(height: 14),
              Wrap(spacing: 6, children: [
                ChoiceChip(label: const Text('Everyone'), selected: cat == null, onSelected: (_) => setState(() => cat = null)),
                for (final k in catLabel.keys) ChoiceChip(label: Text(catLabel[k]!), selected: cat == k, onSelected: (_) => setState(() => cat = k)),
              ]),
              const SizedBox(height: 8),
              for (final r in rows)
                Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ExpansionTile(
                    shape: const Border(), collapsedShape: const Border(),
                    title: Text(r['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text('${r['designation'] ?? ''} · ${r['flag'] ?? r['basis']}', style: TextStyle(fontSize: 12, color: r['flag'] != null ? warn : null)),
                    trailing: Text(inr(r['cost']), style: const TextStyle(fontWeight: FontWeight.w800)),
                    childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                    children: [
                      InfoRow('Rate', r['rateUnit'] == null ? '—' : '${num0(r['rate'], 2)} ${r['rateUnit'].toString().replaceAll('PER_', '/').toLowerCase()}'),
                      InfoRow('Days / OT / output', '${r['days'] ?? '—'} / ${r['otHours'] ?? 0} / ${r['output'] ?? '—'}'),
                      InfoRow('Basic / wages', inr(r['basic'])),
                      InfoRow('Allowances', inr(r['allowances'])),
                      InfoRow('Overtime', inr(r['overtime'])),
                      InfoRow('Transport', inr(r['transport'])),
                      InfoRow('Incentive', inr(r['incentive'])),
                      InfoRow('Gross', inr(r['gross']), bold: true),
                      InfoRow('Employer PF / ESI', '${inr(r['employerPf'])} / ${inr(r['employerEsi'])}'),
                      InfoRow('Cost to company', inr(r['cost']), bold: true),
                    ],
                  ),
                ),
            ]);
          },
        ),
      ]);
}
