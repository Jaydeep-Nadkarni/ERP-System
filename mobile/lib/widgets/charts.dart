import 'dart:math' as math;

import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/format.dart';
import '../core/theme.dart';
import 'common.dart';

class Series {
  final String key;
  final String name;
  final bool bar;
  final Color? color;
  const Series(this.key, this.name, {this.bar = false, this.color});
}

/// Line / bar trend over dates (or any labelled x values). Touch shows the values.
class TrendChart extends StatelessWidget {
  final List<dynamic> data;
  final List<Series> series;
  final String xKey;
  final String Function(dynamic x)? xLabel;
  final double height;
  final String unit;
  const TrendChart({super.key, required this.data, required this.series, this.xKey = 'date', this.xLabel, this.height = 220, this.unit = ''});

  @override
  Widget build(BuildContext context) {
    final colors = context.watch<AppSettings>().palette.chart;
    if (data.isEmpty || data.every((r) => series.every((s) => d0(r[s.key]) == 0))) {
      return const EmptyView(title: 'No data in this period', icon: Icons.show_chart);
    }
    final maxY = data.fold<double>(0, (m, r) => math.max(m, series.fold<double>(0, (a, s) => math.max(a, d0(r[s.key])))));
    final grid = context.isDark ? Colors.white10 : const Color(0xFFEDEEE8);
    final labelOf = xLabel ?? (x) => shortDate(x);
    final step = math.max(1, (data.length / 5).ceil());
    final bottom = AxisTitles(sideTitles: SideTitles(
      showTitles: true, reservedSize: 24, interval: 1,
      getTitlesWidget: (v, meta) {
        final i = v.round();
        if (i < 0 || i >= data.length || i % step != 0) return const SizedBox.shrink();
        return Padding(padding: const EdgeInsets.only(top: 6), child: Text(labelOf(data[i][xKey]), style: TextStyle(fontSize: 10, color: context.cs.onSurfaceVariant)));
      },
    ));
    final left = AxisTitles(sideTitles: SideTitles(
      showTitles: true, reservedSize: 42,
      getTitlesWidget: (v, meta) => v == meta.max ? const SizedBox.shrink() : Text(compact(v), style: TextStyle(fontSize: 10, color: context.cs.onSurfaceVariant)),
    ));
    final titles = FlTitlesData(bottomTitles: bottom, leftTitles: left, topTitles: const AxisTitles(), rightTitles: const AxisTitles());
    final border = FlBorderData(show: false);
    final gridData = FlGridData(drawVerticalLine: false, getDrawingHorizontalLine: (_) => FlLine(color: grid, strokeWidth: 1));
    final legend = series.length > 1
        ? Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Wrap(spacing: 14, runSpacing: 4, children: [
              for (var i = 0; i < series.length; i++)
                Row(mainAxisSize: MainAxisSize.min, children: [
                  Container(width: 9, height: 9, decoration: BoxDecoration(color: series[i].color ?? colors[i % colors.length], shape: BoxShape.circle)),
                  const SizedBox(width: 5),
                  Text(series[i].name, style: const TextStyle(fontSize: 11.5)),
                ]),
            ]),
          )
        : const SizedBox.shrink();

    final anyBar = series.any((s) => s.bar);
    Widget chart;
    if (anyBar && series.every((s) => s.bar)) {
      final n = series.length;
      chart = BarChart(BarChartData(
        maxY: maxY * 1.15, gridData: gridData, borderData: border, titlesData: titles,
        barTouchData: BarTouchData(touchTooltipData: BarTouchTooltipData(
          getTooltipColor: (_) => context.isDark ? const Color(0xFF2A2A2A) : Colors.white,
          getTooltipItem: (g, gi, rod, ri) => BarTooltipItem('${series[ri].name}\n${num0(rod.toY)} $unit', TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: rod.color)),
        )),
        barGroups: [
          for (var i = 0; i < data.length; i++)
            BarChartGroupData(x: i, barsSpace: 2, barRods: [
              for (var s = 0; s < n; s++)
                BarChartRodData(toY: d0(data[i][series[s].key]), color: series[s].color ?? colors[s % colors.length], width: math.max(3, math.min(14, 220 / (data.length * n))), borderRadius: const BorderRadius.vertical(top: Radius.circular(3))),
            ]),
        ],
      ), duration: const Duration(milliseconds: 500));
    } else {
      chart = LineChart(LineChartData(
        minY: 0, maxY: maxY * 1.15, gridData: gridData, borderData: border, titlesData: titles,
        lineTouchData: LineTouchData(touchTooltipData: LineTouchTooltipData(
          getTooltipColor: (_) => context.isDark ? const Color(0xFF2A2A2A) : Colors.white,
          getTooltipItems: (spots) => spots.map((sp) => LineTooltipItem('${series[sp.barIndex].name}: ${num0(sp.y)} $unit', TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: sp.bar.color))).toList(),
        )),
        lineBarsData: [
          for (var s = 0; s < series.length; s++)
            LineChartBarData(
              spots: [for (var i = 0; i < data.length; i++) FlSpot(i.toDouble(), d0(data[i][series[s].key]))],
              isCurved: true, curveSmoothness: 0.25, preventCurveOverShooting: true,
              color: series[s].color ?? colors[s % colors.length], barWidth: 2.6, dotData: const FlDotData(show: false),
              belowBarData: BarAreaData(show: s == 0, gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter,
                  colors: [(series[s].color ?? colors[s % colors.length]).withValues(alpha: 0.28), (series[s].color ?? colors[s % colors.length]).withValues(alpha: 0.0)])),
            ),
        ],
      ), duration: const Duration(milliseconds: 500));
    }
    return Column(children: [SizedBox(height: height, child: Padding(padding: const EdgeInsets.only(right: 8, top: 8), child: chart)), legend]);
  }
}

/// Ranked horizontal bars (top items, defects, customers …). Tap a row to select it.
class BarList extends StatelessWidget {
  final List<dynamic> data;
  final String Function(dynamic) label;
  final double Function(dynamic) value;
  final String unit;
  final int max;
  final void Function(dynamic row)? onTap;
  final bool Function(dynamic row)? selected;
  final bool colorful;
  const BarList({super.key, required this.data, required this.label, required this.value, this.unit = '', this.max = 8, this.onTap, this.selected, this.colorful = true});

  @override
  Widget build(BuildContext context) {
    if (data.isEmpty) return const EmptyView(title: 'Nothing to show', icon: Icons.bar_chart);
    final colors = context.watch<AppSettings>().palette.chart;
    final rows = data.take(max).toList();
    final top = rows.map(value).fold<double>(0, math.max);
    return Column(children: [
      for (var i = 0; i < rows.length; i++)
        InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap == null ? null : () { tap(context); onTap!(rows[i]); },
          child: AnimatedOpacity(
            duration: const Duration(milliseconds: 250),
            opacity: selected == null || selected!(rows[i]) || !data.any((r) => selected!(r)) ? 1 : 0.35,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(label(rows[i]), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600))),
                  Text('${num0(value(rows[i]), value(rows[i]) < 100 ? 1 : 0)} $unit', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: context.cs.onSurfaceVariant)),
                ]),
                const SizedBox(height: 5),
                ProgressBar(value: top == 0 ? 0 : value(rows[i]) / top, color: colorful ? colors[i % colors.length] : context.cs.primary, height: 7),
              ]),
            ),
          ),
        ),
    ]);
  }
}

class Donut extends StatefulWidget {
  final List<dynamic> data;
  final String Function(dynamic) label;
  final double Function(dynamic) value;
  final String unit;
  const Donut({super.key, required this.data, required this.label, required this.value, this.unit = ''});
  @override
  State<Donut> createState() => _DonutState();
}

class _DonutState extends State<Donut> {
  int touched = -1;
  @override
  Widget build(BuildContext context) {
    final rows = widget.data.where((r) => widget.value(r) > 0).toList();
    if (rows.isEmpty) return const EmptyView(title: 'Nothing to show', icon: Icons.donut_large);
    final colors = context.watch<AppSettings>().palette.chart;
    final total = rows.fold<double>(0, (a, r) => a + widget.value(r));
    final sel = touched >= 0 && touched < rows.length ? rows[touched] : null;
    return Column(children: [
      SizedBox(
        height: 180,
        child: Stack(alignment: Alignment.center, children: [
          PieChart(PieChartData(
            sectionsSpace: 2, centerSpaceRadius: 52,
            pieTouchData: PieTouchData(touchCallback: (e, r) {
              if (!e.isInterestedForInteractions) return;
              setState(() => touched = r?.touchedSection?.touchedSectionIndex ?? -1);
            }),
            sections: [
              for (var i = 0; i < rows.length; i++)
                PieChartSectionData(value: widget.value(rows[i]), color: colors[i % colors.length], radius: i == touched ? 34 : 26, showTitle: false),
            ],
          ), duration: const Duration(milliseconds: 400)),
          Column(mainAxisSize: MainAxisSize.min, children: [
            Text(sel == null ? 'Total' : widget.label(sel), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: context.cs.onSurfaceVariant)),
            Text(compact(sel == null ? total : widget.value(sel)), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            if (sel != null) Text(pct(widget.value(sel) / total * 100), style: TextStyle(fontSize: 11, color: context.cs.onSurfaceVariant)),
          ]),
        ]),
      ),
      const SizedBox(height: 8),
      Wrap(spacing: 12, runSpacing: 6, alignment: WrapAlignment.center, children: [
        for (var i = 0; i < rows.length && i < 10; i++)
          GestureDetector(
            onTap: () => setState(() => touched = touched == i ? -1 : i),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 9, height: 9, decoration: BoxDecoration(color: colors[i % colors.length], shape: BoxShape.circle)),
              const SizedBox(width: 4),
              Text(widget.label(rows[i]), style: TextStyle(fontSize: 11.5, fontWeight: i == touched ? FontWeight.w800 : FontWeight.w500)),
            ]),
          ),
      ]),
    ]);
  }
}
