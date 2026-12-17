import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/theme.dart';

// ───────────────────────── feedback ─────────────────────────

void toast(BuildContext context, String msg, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      content: Text(msg),
      behavior: SnackBarBehavior.floating,
      backgroundColor: error ? bad : null,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    ));
}

void tap(BuildContext context) {
  if (context.read<AppSettings>().haptics) HapticFeedback.selectionClick();
}

class EmptyView extends StatelessWidget {
  final String title;
  final String? message;
  final IconData icon;
  const EmptyView({super.key, required this.title, this.message, this.icon = Icons.inbox_outlined});
  @override
  Widget build(BuildContext context) {
    final cute = context.watch<AppSettings>().palette.cute && context.watch<AppSettings>().stickers;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 36, horizontal: 24),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        cute ? const Sticker('bunny', size: 64) : Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: context.cs.primaryContainer, shape: BoxShape.circle),
          child: Icon(icon, color: context.cs.primary, size: 28),
        ),
        const SizedBox(height: 12),
        Text(title, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
        if (message != null) ...[
          const SizedBox(height: 4),
          Text(message!, textAlign: TextAlign.center, style: TextStyle(color: context.cs.onSurfaceVariant, fontSize: 13)),
        ],
      ]),
    );
  }
}

class ErrorView extends StatelessWidget {
  final Object error;
  final VoidCallback? onRetry;
  const ErrorView({super.key, required this.error, this.onRetry});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(24),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.cloud_off_rounded, color: bad, size: 36),
          const SizedBox(height: 10),
          Text(errorText(error), textAlign: TextAlign.center, style: TextStyle(color: context.cs.onSurfaceVariant)),
          if (onRetry != null) ...[const SizedBox(height: 12), OutlinedButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh), label: const Text('Try again'))],
        ]),
      );
}

/// Pulsing grey blocks while data loads.
class Skeleton extends StatefulWidget {
  final double height;
  final double? width;
  final double radius;
  const Skeleton({super.key, this.height = 16, this.width, this.radius = 12});
  @override
  State<Skeleton> createState() => _SkeletonState();
}

class _SkeletonState extends State<Skeleton> with SingleTickerProviderStateMixin {
  late final AnimationController c = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat(reverse: true);
  @override
  void dispose() { c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => FadeTransition(
        opacity: Tween(begin: 0.45, end: 1.0).animate(c),
        child: Container(height: widget.height, width: widget.width, decoration: BoxDecoration(color: context.cs.surfaceContainerHigh, borderRadius: BorderRadius.circular(widget.radius))),
      );
}

class LoadingList extends StatelessWidget {
  final int rows;
  const LoadingList({super.key, this.rows = 5});
  @override
  Widget build(BuildContext context) => Column(children: List.generate(rows, (i) => const Padding(padding: EdgeInsets.only(bottom: 10), child: Skeleton(height: 72, radius: 16))));
}

/// Loads data once (and on pull-to-refresh). `builder(data, reload)`.
class AsyncView extends StatefulWidget {
  final Future<dynamic> Function() load;
  final Widget Function(BuildContext, dynamic data, Future<void> Function() reload) builder;
  final Widget? loading;
  final Object? reloadKey;
  const AsyncView({super.key, required this.load, required this.builder, this.loading, this.reloadKey});
  @override
  State<AsyncView> createState() => _AsyncViewState();
}

class _AsyncViewState extends State<AsyncView> {
  dynamic data;
  Object? error;
  bool loading = true;

  @override
  void initState() { super.initState(); _run(); }
  @override
  void didUpdateWidget(covariant AsyncView old) {
    super.didUpdateWidget(old);
    if (old.reloadKey != widget.reloadKey) _run();
  }

  Future<void> _run() async {
    setState(() { loading = data == null; error = null; });
    try {
      final d = await widget.load();
      if (mounted) setState(() { data = d; loading = false; });
    } catch (e) {
      if (mounted) setState(() { error = e; loading = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (loading && data == null) return widget.loading ?? const Padding(padding: EdgeInsets.all(16), child: LoadingList());
    if (error != null && data == null) return Center(child: ErrorView(error: error!, onRetry: _run));
    return widget.builder(context, data, _run);
  }
}

// ───────────────────────── cards ─────────────────────────

class SectionCard extends StatelessWidget {
  final String? title;
  final String? subtitle;
  final Widget? trailing;
  final Widget child;
  final EdgeInsets padding;
  final IconData? icon;
  const SectionCard({super.key, this.title, this.subtitle, this.trailing, required this.child, this.padding = const EdgeInsets.fromLTRB(16, 4, 16, 16), this.icon});
  @override
  Widget build(BuildContext context) => Card(
        clipBehavior: Clip.antiAlias,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (title != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 10, 8),
              child: Row(children: [
                if (icon != null) ...[Icon(icon, size: 18, color: context.cs.primary), const SizedBox(width: 8)],
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title!, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                  if (subtitle != null) Text(subtitle!, style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)),
                ])),
                ?trailing,
              ]),
            ),
          Padding(padding: padding, child: child),
        ]),
      );
}

class KpiCard extends StatelessWidget {
  final String label;
  final String value;
  final String? unit;
  final String? sub;
  final IconData? icon;
  final double? change;
  final String goodWhen; // up | down | neutral
  final VoidCallback? onTap;
  final bool accent;
  final Color? tone;
  const KpiCard({super.key, required this.label, required this.value, this.unit, this.sub, this.icon, this.change, this.goodWhen = 'up', this.onTap, this.accent = false, this.tone});

  @override
  Widget build(BuildContext context) {
    final p = context.watch<AppSettings>().palette;
    final dark = context.isDark;
    final fg = accent ? Colors.white : (dark ? Colors.white : p.b950);
    final subC = accent ? Colors.white70 : context.cs.onSurfaceVariant;
    Widget? chg;
    if (change != null) {
      final up = change! > 0;
      final isGood = goodWhen == 'neutral' ? null : (up == (goodWhen == 'up'));
      final c = accent ? Colors.white : isGood == null ? subC : (isGood ? good : bad);
      chg = Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(up ? Icons.north_east_rounded : Icons.south_east_rounded, size: 13, color: c),
        Text('${change!.abs().toStringAsFixed(1)}%', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: c)),
      ]);
    }
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(p.cute ? 22 : 16),
        onTap: onTap == null ? null : () { tap(context); onTap!(); },
        child: Ink(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(p.cute ? 22 : 16),
            gradient: accent ? LinearGradient(colors: [p.b700, p.b500], begin: Alignment.topLeft, end: Alignment.bottomRight) : null,
            color: accent ? null : (dark ? p.darkCard : Colors.white),
            border: accent ? null : Border.all(color: tone?.withValues(alpha: 0.5) ?? (dark ? Colors.white10 : (p.cute ? const Color(0xFFF7DCE8) : const Color(0xFFE7E8E0)))),
            boxShadow: accent ? [BoxShadow(color: p.b700.withValues(alpha: 0.28), blurRadius: 18, offset: const Offset(0, 8))] : null,
          ),
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Row(children: [
              Expanded(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: subC))),
              if (icon != null) Icon(icon, size: 17, color: accent ? Colors.white70 : (tone ?? p.b500)),
            ]),
            const SizedBox(height: 8),
            FittedBox(
              fit: BoxFit.scaleDown, alignment: Alignment.centerLeft,
              child: Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
                Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: tone ?? fg, letterSpacing: -0.5)),
                if (unit != null) Text(' $unit', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: subC)),
              ]),
            ),
            if (sub != null || chg != null) ...[
              const SizedBox(height: 4),
              Row(children: [
                ?chg,
                if (chg != null && sub != null) const SizedBox(width: 6),
                if (sub != null) Expanded(child: Text(sub!, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: subC))),
              ]),
            ],
          ]),
        ),
      ),
    );
  }
}

/// Two-column responsive grid of KPI cards (3–4 columns on tablets).
class KpiGrid extends StatelessWidget {
  final List<Widget> children;
  const KpiGrid({super.key, required this.children});
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, c) {
        final cols = c.maxWidth > 900 ? 4 : c.maxWidth > 600 ? 3 : 2;
        const gap = 10.0;
        final w = (c.maxWidth - gap * (cols - 1)) / cols;
        return Wrap(spacing: gap, runSpacing: gap, children: children.map((e) => SizedBox(width: w, child: e)).toList());
      });
}

class Pill extends StatelessWidget {
  final String text;
  final Color color;
  final IconData? icon;
  const Pill(this.text, {super.key, required this.color, this.icon});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(color: color.withValues(alpha: context.isDark ? 0.22 : 0.12), borderRadius: BorderRadius.circular(20)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icon != null) ...[Icon(icon, size: 12, color: color), const SizedBox(width: 3)],
          Text(text, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color)),
        ]),
      );
}

Color statusColor(String? s) {
  switch ((s ?? '').toUpperCase()) {
    case 'APPROVED': case 'ACTIVE': case 'OK': case 'CLOSED': case 'DELIVERED': case 'ON_TIME': case 'EARLY': case 'FULLY_DISPATCHED': case 'GOOD': case 'FINAL':
      return good;
    case 'PENDING': case 'SUBMITTED': case 'MODERATE': case 'DRAFT': case 'PARTIALLY_DISPATCHED': case 'DISPATCHED': case 'MEDIUM': case 'RUNNING':
      return warn;
    case 'REJECTED': case 'REVERSED': case 'LOW': case 'CRITICAL': case 'DELAYED': case 'OVERDUE': case 'HIGH': case 'BAD':
      return bad;
    default:
      return info;
  }
}

class StatusPill extends StatelessWidget {
  final String? status;
  const StatusPill(this.status, {super.key});
  @override
  Widget build(BuildContext context) => Pill(titleCase(status), color: statusColor(status));
}

class ProgressBar extends StatelessWidget {
  final double value; // 0..1
  final Color? color;
  final double height;
  final double? marker; // 0..1 expected position
  const ProgressBar({super.key, required this.value, this.color, this.height = 8, this.marker});
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (ctx, c) {
        final v = value.clamp(0.0, 1.0);
        return SizedBox(
          height: height + 6,
          child: Stack(alignment: Alignment.centerLeft, children: [
            Container(height: height, decoration: BoxDecoration(color: context.cs.surfaceContainerHigh, borderRadius: BorderRadius.circular(height))),
            TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: v), duration: const Duration(milliseconds: 900), curve: Curves.easeOutCubic,
              builder: (_, x, _) => Container(width: c.maxWidth * x, height: height, decoration: BoxDecoration(color: color ?? context.cs.primary, borderRadius: BorderRadius.circular(height))),
            ),
            if (marker != null)
              Positioned(left: (c.maxWidth * marker!.clamp(0.0, 1.0)) - 1, child: Container(width: 2, height: height + 6, color: context.cs.onSurface.withValues(alpha: 0.55))),
          ]),
        );
      });
}

// ───────────────────────── stickers (Anjali Pink only) ─────────────────────────

class Sticker extends StatelessWidget {
  final String name;
  final double size;
  final double rotate;
  const Sticker(this.name, {super.key, this.size = 40, this.rotate = 0});
  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppSettings>();
    if (!s.palette.cute || !s.stickers) return const SizedBox.shrink();
    return Transform.rotate(angle: rotate * 3.14159 / 180, child: SvgPicture.asset('assets/stickers/$name.svg', width: size, height: size));
  }
}

/// Gently floating sticker.
class FloatingSticker extends StatefulWidget {
  final String name;
  final double size;
  final double rotate;
  final int delayMs;
  const FloatingSticker(this.name, {super.key, this.size = 40, this.rotate = 0, this.delayMs = 0});
  @override
  State<FloatingSticker> createState() => _FloatingStickerState();
}

class _FloatingStickerState extends State<FloatingSticker> with SingleTickerProviderStateMixin {
  late final AnimationController c = AnimationController(vsync: this, duration: const Duration(milliseconds: 2400));
  @override
  void initState() {
    super.initState();
    Future.delayed(Duration(milliseconds: widget.delayMs), () { if (mounted) c.repeat(reverse: true); });
  }
  @override
  void dispose() { c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => AnimatedBuilder(
        animation: c,
        builder: (_, child) => Transform.translate(offset: Offset(0, -5 * Curves.easeInOut.transform(c.value)), child: child),
        child: Sticker(widget.name, size: widget.size, rotate: widget.rotate),
      );
}

// ───────────────────────── date range ─────────────────────────

const rangePresets = [
  ('today', 'Today'), ('yesterday', 'Yesterday'), ('thisWeek', 'This week'), ('thisMonth', 'This month'),
  ('prevMonth', 'Last month'), ('last30', 'Last 30 days'), ('thisQuarter', 'This quarter'), ('thisYear', 'This FY'),
];

class RangeChips extends StatelessWidget {
  final String value;
  final ValueChanged<String> onChanged;
  const RangeChips({super.key, required this.value, required this.onChanged});
  @override
  Widget build(BuildContext context) => SizedBox(
        height: 40,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          itemCount: rangePresets.length,
          separatorBuilder: (_, _) => const SizedBox(width: 6),
          itemBuilder: (_, i) {
            final (id, label) = rangePresets[i];
            final sel = id == value;
            return ChoiceChip(
              label: Text(label), selected: sel, showCheckmark: false,
              labelStyle: TextStyle(fontWeight: FontWeight.w600, fontSize: 12.5, color: sel ? context.cs.onPrimary : context.cs.onSurface),
              selectedColor: context.cs.primary,
              backgroundColor: context.cs.surfaceContainer,
              onSelected: (_) { tap(context); onChanged(id); },
            );
          },
        ),
      );
}

// ───────────────────────── searchable picker (lookups) ─────────────────────────

class Option {
  final int value;
  final String label;
  final String? sub;
  Option(this.value, this.label, [this.sub]);
}

Future<Option?> pickOption(BuildContext context, {required String source, required String title, Map<String, dynamic>? params}) {
  return showModalBottomSheet<Option>(
    context: context, isScrollControlled: true, useSafeArea: true,
    builder: (_) => _PickerSheet(source: source, title: title, params: params),
  );
}

class _PickerSheet extends StatefulWidget {
  final String source, title;
  final Map<String, dynamic>? params;
  const _PickerSheet({required this.source, required this.title, this.params});
  @override
  State<_PickerSheet> createState() => _PickerSheetState();
}

class _PickerSheetState extends State<_PickerSheet> {
  String q = '';
  List<Option> rows = [];
  bool loading = true;
  Object? error;
  Timer? t;

  @override
  void initState() { super.initState(); _load(); }
  @override
  void dispose() { t?.cancel(); super.dispose(); }

  Future<void> _load() async {
    setState(() => loading = true);
    try {
      final r = await Api.i.get('/lookups/options/${widget.source}', {'search': q, 'limit': 50, ...?widget.params});
      rows = (r as List).map((e) => Option(e['value'] as int, e['label'].toString(), e['sub']?.toString())).toList();
      error = null;
    } catch (e) {
      error = e;
    }
    if (mounted) setState(() => loading = false);
  }

  @override
  Widget build(BuildContext context) => SizedBox(
        height: MediaQuery.of(context).size.height * 0.8,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(widget.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 10),
              TextField(
                autofocus: true,
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search…'),
                onChanged: (v) { q = v; t?.cancel(); t = Timer(const Duration(milliseconds: 280), _load); },
              ),
            ]),
          ),
          if (loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: error != null
                ? ErrorView(error: error!, onRetry: _load)
                : rows.isEmpty && !loading
                    ? const EmptyView(title: 'No matches')
                    : ListView.builder(
                        itemCount: rows.length,
                        itemBuilder: (_, i) => ListTile(
                          title: Text(rows[i].label, style: const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: rows[i].sub == null || rows[i].sub!.isEmpty ? null : Text(rows[i].sub!),
                          onTap: () => Navigator.pop(context, rows[i]),
                        ),
                      ),
          ),
        ]),
      );
}

/// Form field that opens the searchable picker.
class PickerField extends StatelessWidget {
  final String label;
  final Option? value;
  final String source;
  final ValueChanged<Option?> onChanged;
  final Map<String, dynamic>? params;
  final IconData icon;
  const PickerField({super.key, required this.label, required this.value, required this.source, required this.onChanged, this.params, this.icon = Icons.search});
  @override
  Widget build(BuildContext context) => InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () async {
          final o = await pickOption(context, source: source, title: label, params: params);
          if (o != null) onChanged(o);
        },
        child: InputDecorator(
          decoration: InputDecoration(labelText: label, prefixIcon: Icon(icon), suffixIcon: value == null ? const Icon(Icons.expand_more) : IconButton(icon: const Icon(Icons.close), onPressed: () => onChanged(null))),
          isEmpty: value == null,
          child: value == null ? null : Text(value!.label, maxLines: 1, overflow: TextOverflow.ellipsis),
        ),
      );
}

/// Date with one-tap Today / Yesterday, ‹ › to step a day, and a full calendar on tap.
class DateField extends StatelessWidget {
  final String label;
  final DateTime value;
  final ValueChanged<DateTime> onChanged;
  final DateTime? last;
  final bool quick;
  const DateField({super.key, required this.label, required this.value, required this.onChanged, this.last, this.quick = true});

  DateTime get _max => last ?? DateTime.now().add(const Duration(days: 3650));
  bool _ok(DateTime d) => !DateTime(d.year, d.month, d.day).isAfter(DateTime(_max.year, _max.month, _max.day)) && d.isAfter(DateTime(2015));

  Future<void> _open(BuildContext context) async {
    tap(context);
    final d = await showDatePicker(
      context: context, initialDate: value.isAfter(_max) ? _max : value, firstDate: DateTime(2015), lastDate: _max,
      helpText: label, initialEntryMode: DatePickerEntryMode.calendar,
    );
    if (d != null) onChanged(d);
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final v = DateTime(value.year, value.month, value.day);
    final prev = v.subtract(const Duration(days: 1)), next = v.add(const Duration(days: 1));
    final rel = v == today ? 'Today' : v == today.subtract(const Duration(days: 1)) ? 'Yesterday' : DateFormat('EEEE').format(v);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      InputDecorator(
        decoration: InputDecoration(labelText: label, prefixIcon: const Icon(Icons.event_rounded), contentPadding: const EdgeInsets.fromLTRB(0, 6, 4, 6)),
        child: Row(children: [
          Expanded(
            child: InkWell(
              borderRadius: BorderRadius.circular(8),
              onTap: () => _open(context),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                  Text(DateFormat('dd MMM yyyy').format(v), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                  Text(rel, style: TextStyle(fontSize: 11.5, color: context.cs.onSurfaceVariant)),
                ]),
              ),
            ),
          ),
          IconButton(visualDensity: VisualDensity.compact, tooltip: 'Previous day', icon: const Icon(Icons.chevron_left_rounded), onPressed: _ok(prev) ? () { tap(context); onChanged(prev); } : null),
          IconButton(visualDensity: VisualDensity.compact, tooltip: 'Next day', icon: const Icon(Icons.chevron_right_rounded), onPressed: _ok(next) ? () { tap(context); onChanged(next); } : null),
          IconButton(visualDensity: VisualDensity.compact, tooltip: 'Calendar', icon: Icon(Icons.calendar_month_rounded, color: context.cs.primary), onPressed: () => _open(context)),
        ]),
      ),
      if (quick)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Wrap(spacing: 6, children: [
            for (final q in [('Today', today), ('Yesterday', today.subtract(const Duration(days: 1))), ('2 days ago', today.subtract(const Duration(days: 2)))])
              if (_ok(q.$2))
                ChoiceChip(
                  visualDensity: VisualDensity.compact, showCheckmark: false, label: Text(q.$1, style: const TextStyle(fontSize: 12.5)),
                  selected: v == q.$2, onSelected: (_) { tap(context); onChanged(q.$2); },
                ),
          ]),
        ),
    ]);
  }
}

Future<String?> askReason(BuildContext context, {required String title, String action = 'Delete', String? message}) {
  final ctl = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => StatefulBuilder(builder: (ctx, set) => AlertDialog(
          title: Text(title),
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (message != null) Text(message, style: TextStyle(color: ctx.cs.onSurfaceVariant)),
            const SizedBox(height: 12),
            TextField(controller: ctl, autofocus: true, decoration: const InputDecoration(labelText: 'Reason (required)'), onChanged: (_) => set(() {})),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(style: FilledButton.styleFrom(backgroundColor: bad, minimumSize: const Size(0, 40)), onPressed: ctl.text.trim().length < 3 ? null : () => Navigator.pop(ctx, ctl.text.trim()), child: Text(action)),
          ],
        )),
  );
}

// ───────────────────────── paged list (server pagination + infinite scroll) ─────────────────────────

class PagedList extends StatefulWidget {
  final String path;
  final Map<String, dynamic> params;
  final Widget Function(BuildContext, Map<String, dynamic> row, VoidCallback reload) itemBuilder;
  final String emptyTitle;
  final String? searchHint;
  final Widget? header;
  final EdgeInsets padding;
  const PagedList({super.key, required this.path, this.params = const {}, required this.itemBuilder, this.emptyTitle = 'Nothing here yet', this.searchHint, this.header, this.padding = const EdgeInsets.fromLTRB(16, 8, 16, 100)});
  @override
  State<PagedList> createState() => PagedListState();
}

class PagedListState extends State<PagedList> {
  final rows = <Map<String, dynamic>>[];
  int page = 1, total = 0, pages = 1;
  bool loading = false;
  Object? error;
  String search = '';
  Timer? debounce;
  final scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    reload();
    scroll.addListener(() {
      if (scroll.position.pixels > scroll.position.maxScrollExtent - 400 && !loading && page < pages) _load(page + 1);
    });
  }

  @override
  void didUpdateWidget(covariant PagedList old) {
    super.didUpdateWidget(old);
    if (old.path != widget.path || old.params.toString() != widget.params.toString()) reload();
  }

  @override
  void dispose() { scroll.dispose(); debounce?.cancel(); super.dispose(); }

  Future<void> reload() => _load(1);

  Future<void> _load(int p) async {
    setState(() { loading = true; if (p == 1) error = null; });
    try {
      final r = await Api.i.get(widget.path, {'page': p, 'pageSize': 30, 'search': search, ...widget.params});
      final data = (r is Map ? r['data'] : r) as List;
      final meta = r is Map ? r['meta'] as Map? : null;
      if (!mounted) return;
      setState(() {
        if (p == 1) rows.clear();
        rows.addAll(data.map((e) => Map<String, dynamic>.from(e as Map)));
        page = p;
        total = (meta?['total'] as int?) ?? rows.length;
        pages = (meta?['pages'] as int?) ?? 1;
        loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { error = e; loading = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: reload,
      child: CustomScrollView(
        controller: scroll,
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          if (widget.header != null) SliverToBoxAdapter(child: widget.header!),
          if (widget.searchHint != null)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                child: TextField(
                  decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: widget.searchHint, isDense: true),
                  onChanged: (v) { search = v; debounce?.cancel(); debounce = Timer(const Duration(milliseconds: 350), reload); },
                ),
              ),
            ),
          if (rows.isNotEmpty || total > 0)
            SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.fromLTRB(20, 6, 20, 0), child: Text('$total record${total == 1 ? '' : 's'}', style: TextStyle(fontSize: 12, color: context.cs.onSurfaceVariant)))),
          if (error != null && rows.isEmpty)
            SliverFillRemaining(hasScrollBody: false, child: Center(child: ErrorView(error: error!, onRetry: reload)))
          else if (loading && rows.isEmpty)
            const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(16), child: LoadingList()))
          else if (rows.isEmpty)
            SliverFillRemaining(hasScrollBody: false, child: Center(child: EmptyView(title: widget.emptyTitle)))
          else
            SliverPadding(
              padding: widget.padding,
              sliver: SliverList.builder(
                itemCount: rows.length + (page < pages ? 1 : 0),
                itemBuilder: (ctx, i) => i >= rows.length
                    ? const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator(strokeWidth: 2)))
                    : Padding(padding: const EdgeInsets.only(bottom: 10), child: widget.itemBuilder(ctx, rows[i], reload)),
              ),
            ),
        ],
      ),
    );
  }
}

/// Key/value row used in detail sheets.
class InfoRow extends StatelessWidget {
  final String label;
  final String value;
  final bool bold;
  const InfoRow(this.label, this.value, {super.key, this.bold = false});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(flex: 5, child: Text(label, style: TextStyle(color: context.cs.onSurfaceVariant, fontSize: 13))),
          Expanded(flex: 6, child: Text(value, textAlign: TextAlign.right, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w600, fontSize: 13.5))),
        ]),
      );
}

/// Staggered fade/slide-in for list children.
class Appear extends StatelessWidget {
  final Widget child;
  final int index;
  const Appear({super.key, required this.child, this.index = 0});
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: Duration(milliseconds: 380 + (index.clamp(0, 8) * 60)),
        curve: Curves.easeOutCubic,
        builder: (_, v, c) => Opacity(opacity: v, child: Transform.translate(offset: Offset(0, 18 * (1 - v)), child: c)),
        child: child,
      );
}
