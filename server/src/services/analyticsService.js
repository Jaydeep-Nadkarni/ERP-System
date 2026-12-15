'use strict';
/**
 * Analytics — every number is computed from transactional records for the requested range and the
 * previous comparable range. When the source data does not exist the metric is returned as null
 * together with a `missing` note — never as an invented value.
 */
const { prisma, Prisma } = require('../config/prisma');
const settings = require('./settingsService');
const inventory = require('./inventoryService');
const po = require('./poService');
const hr = require('./hrService');
const { D, num, pct } = require('../utils/decimal');
const { resolveRange, ymd, today, addDays, dayjs, diffDays } = require('../utils/dates');

const n = (v, dp = 3) => (v === null || v === undefined ? 0 : num(v, dp));
const cmp = (cur, prev) => ({ value: cur, previous: prev, changePct: prev === null || prev === undefined || prev === 0 ? null : +(((cur - prev) / Math.abs(prev)) * 100).toFixed(1) });

function bucketExpr(granularity, col) {
  const g = ['day', 'week', 'month'].includes(granularity) ? granularity : 'day';
  return Prisma.raw(`date_trunc('${g}', ${col})::date`);
}
const autoGranularity = (r) => (r.days > 120 ? 'month' : r.days > 45 ? 'week' : 'day');

// ───────────────────────────── shared aggregates ─────────────────────────────

async function productionTotals(from, to, extra = Prisma.empty) {
  const [r] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(qty),0) AS qty, COALESCE(SUM(weight),0) AS weight, COALESCE(SUM(good_qty),0) AS good_qty,
           COALESCE(SUM(good_weight),0) AS good_weight, COUNT(DISTINCT heat_no)::int AS heats, COUNT(*)::int AS entries
    FROM reporting.fact_production WHERE date BETWEEN ${from} AND ${to} ${extra}`;
  return { qty: n(r.qty), weight: n(r.weight), goodQty: n(r.good_qty), goodWeight: n(r.good_weight), heats: r.heats, entries: r.entries };
}

async function qualityTotals(from, to) {
  const [r] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(inspected_qty),0) AS inspected, COALESCE(SUM(rejected_qty),0) AS rejected, COALESCE(SUM(rejected_weight),0) AS rejected_weight, COUNT(*)::int AS inspections
    FROM (SELECT * FROM reporting.fact_quality_inspection WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) qi WHERE date BETWEEN ${from} AND ${to}`;
  return { inspected: n(r.inspected), rejected: n(r.rejected), rejectedWeight: n(r.rejected_weight), inspections: r.inspections, rejectionPct: pct(r.rejected, r.inspected, 2) };
}

async function dispatchTotals(from, to) {
  const [r] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(qty),0) AS qty, COALESCE(SUM(weight),0) AS weight, COUNT(DISTINCT dispatch_id)::int AS batches,
           COUNT(*) FILTER (WHERE delivery_performance IN ('EARLY','ON_TIME'))::int AS on_time_lines,
           COUNT(*) FILTER (WHERE delivery_performance <> 'NO_COMMITMENT')::int AS measured_lines,
           COALESCE(AVG(delay_days) FILTER (WHERE delay_days IS NOT NULL),0) AS avg_delay
    FROM reporting.fact_dispatch WHERE date BETWEEN ${from} AND ${to}`;
  return { qty: n(r.qty), weight: n(r.weight), batches: r.batches, onTimePct: pct(r.on_time_lines, r.measured_lines, 1), avgDelayDays: n(r.avg_delay, 1), measured: r.measured_lines };
}

async function purchaseTotals(from, to) {
  const [r] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(total_amount),0) AS total, COALESCE(SUM(taxable_amount),0) AS taxable, COUNT(*)::int AS inwards,
           COUNT(*) FILTER (WHERE unit_rate IS NULL)::int AS unpriced
    FROM material_inwards WHERE inward_date BETWEEN ${from} AND ${to} AND status = 'ACTIVE'`;
  return { total: n(r.total, 2), taxable: n(r.taxable, 2), inwards: r.inwards, unpriced: r.unpriced };
}

async function consumptionTotals(from, to) {
  const rows = await prisma.$queryRaw`
    SELECT u.code AS uom, COALESCE(SUM(c.qty),0) AS qty FROM material_consumptions c
    JOIN materials m ON m.id = c.material_id JOIN units_of_measure u ON u.id = m.uom_id
    WHERE c.consumption_date BETWEEN ${from} AND ${to} AND c.status = 'ACTIVE' GROUP BY u.code`;
  const byUom = Object.fromEntries(rows.map((r) => [r.uom, n(r.qty)]));
  return { kg: byUom.KG || 0, byUom };
}

/**
 * Fixed monthly target (Production → Targets, one row per month).
 * Achievement is always "month completion": production from the 1st of the month(s) up to the range end,
 * against the FULL monthly target of every month the range touches — so Today, This week and This month
 * all show the same month-to-date completion, and a multi-month range sums whole months.
 */
async function targetProgress(from, to) {
  const mStart = dayjs.utc(from).startOf('month');
  const mEnd = dayjs.utc(to).startOf('month');
  const targets = await prisma.productionTarget.findMany({ where: { periodType: 'MONTH', mouldingType: null, periodStart: { gte: mStart.toDate(), lte: mEnd.toDate() } } });
  const months = mEnd.diff(mStart, 'month') + 1;
  const tset = targets.filter((t) => t.targetWeight !== null);
  const target = tset.length ? tset.reduce((a, t) => a + Number(t.targetWeight), 0) : null;
  const t = today();
  const end = dayjs.utc(to).isAfter(dayjs.utc(t)) ? dayjs.utc(t) : dayjs.utc(to);
  // only months that have a target count towards completion (a year with one target month is not 500 % done)
  const byMonth = await prisma.$queryRaw`SELECT to_char(date, 'YYYY-MM') AS m, SUM(weight) AS weight FROM reporting.fact_production
    WHERE date BETWEEN ${mStart.toDate()} AND ${end.toDate()} GROUP BY 1`;
  const targetMonths = new Set(tset.map((x) => dayjs.utc(x.periodStart).format('YYYY-MM')));
  const prod = { weight: +byMonth.filter((r) => targetMonths.has(r.m)).reduce((acc, r) => acc + n(r.weight), 0).toFixed(2) };
  const allWeight = +byMonth.reduce((acc, r) => acc + n(r.weight), 0).toFixed(2);
  const lastMonthEnd = mEnd.endOf('month').startOf('day');
  const totalDays = lastMonthEnd.diff(mStart, 'day') + 1;
  const elapsed = Math.min(totalDays, Math.max(0, end.diff(mStart, 'day') + 1));
  return {
    target: target !== null ? Math.round(target) : null,
    actual: prod.weight, actualAll: allWeight,
    achievementPct: target ? +((prod.weight / target) * 100).toFixed(1) : null,
    expectedPct: +((elapsed / totalDays) * 100).toFixed(1), // where the month should be by today
    months, missingMonths: months - tset.length,
    from: mStart.format('YYYY-MM-DD'), to: end.format('YYYY-MM-DD'),
    label: months === 1 ? mStart.format('MMM YYYY') : `${mStart.format('MMM YYYY')} – ${mEnd.format('MMM YYYY')}`,
  };
}
/** Back-compat: the full monthly target for the months a range touches. */
async function targetFor(from, to) { return (await targetProgress(from, to)).target; }

async function series(sqlFrom, dateCol, valueExprs, from, to, granularity, extraWhere = Prisma.sql``) {
  const b = bucketExpr(granularity, dateCol);
  const rows = await prisma.$queryRaw`SELECT ${b} AS bucket, ${valueExprs} FROM ${sqlFrom} WHERE ${Prisma.raw(dateCol)} BETWEEN ${from} AND ${to} ${extraWhere} GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => {
    const o = { date: ymd(r.bucket) };
    for (const [k, v] of Object.entries(r)) if (k !== 'bucket') o[k] = n(v, 2);
    return o;
  });
}

/** Fill missing buckets with zeros so charts have continuous axes. */
function fillSeries(points, from, to, granularity, keys) {
  const map = new Map(points.map((p) => [p.date, p]));
  const out = [];
  let d = dayjs.utc(from).startOf(granularity === 'week' ? 'isoWeek' : granularity);
  if (granularity === 'week') d = dayjs.utc(from).startOf('week').add(1, 'day'); // Postgres weeks start Monday
  const end = dayjs.utc(to);
  let guard = 0;
  while (!d.isAfter(end) && guard++ < 2000) {
    const k = d.format('YYYY-MM-DD');
    out.push(map.get(k) || { date: k, ...Object.fromEntries(keys.map((x) => [x, 0])) });
    d = d.add(1, granularity);
  }
  // include points that did not align (e.g. week boundaries)
  for (const p of points) if (!out.find((o) => o.date === p.date)) out.push(p);
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ───────────────────────────── management dashboard ─────────────────────────────

async function management(q) {
  const r = resolveRange(q.preset, q.from, q.to);
  const g = q.granularity || autoGranularity(r);
  const [prod, prodPrev, qual, qualPrev, disp, dispPrev, pur, purPrev, cons, consPrev, target, targetPrev] = await Promise.all([
    productionTotals(r.from, r.to), productionTotals(r.prevFrom, r.prevTo),
    qualityTotals(r.from, r.to), qualityTotals(r.prevFrom, r.prevTo),
    dispatchTotals(r.from, r.to), dispatchTotals(r.prevFrom, r.prevTo),
    purchaseTotals(r.from, r.to), purchaseTotals(r.prevFrom, r.prevTo),
    consumptionTotals(r.from, r.to), consumptionTotals(r.prevFrom, r.prevTo),
    targetProgress(r.from, r.to), targetProgress(r.prevFrom, r.prevTo),
  ]);
  const stock = await inventory.stockList();
  const lines = await po.listLines({ open: 'true' });
  const headers = await po.listPOs({ open: 'true' });
  const openPos = headers.filter((h) => !['CLOSED', 'CANCELLED', 'FULLY_DISPATCHED'].includes(h.status));
  const overdueLines = lines.filter((l) => l.overdueDays > 0);
  const employees = await prisma.employee.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true });
  const activeEmployees = employees.find((e) => e.status === 'ACTIVE')?._count || 0;

  const trend = fillSeries(await series(Prisma.raw('reporting.fact_production'), 'date', Prisma.sql`SUM(weight) AS production, SUM(good_weight) AS good`, r.from, r.to, g), r.from, r.to, g, ['production', 'good']);
  const dispTrend = await series(Prisma.raw('reporting.fact_dispatch'), 'date', Prisma.sql`SUM(weight) AS dispatch`, r.from, r.to, g);
  const dmap = new Map(dispTrend.map((p) => [p.date, p.dispatch]));
  for (const p of trend) p.dispatch = dmap.get(p.date) || 0;

  const pending = {
    stockAdjustments: await prisma.stockAdjustment.count({ where: { status: 'PENDING' } }),
    stockVerifications: await prisma.stockVerification.count({ where: { status: 'PENDING' } }),
    productionApprovals: await prisma.productionEntry.count({ where: { status: 'PENDING', recordStatus: 'ACTIVE' } }),
    poAdjustments: await prisma.poQtyAdjustment.count({ where: { status: 'PENDING' } }),
    posAwaitingClosure: headers.filter((h) => h.status === 'FULLY_DISPATCHED' && h.state === 'ACTIVE').length,
    purchaseRequests: await prisma.purchaseRequest.count({ where: { status: 'SUBMITTED' } }),
    draftPurchaseOrders: await prisma.purchaseOrder.count({ where: { status: 'DRAFT' } }),
  };
  const alertsBySeverity = await prisma.alert.groupBy({ by: ['severity'], where: { status: { not: 'RESOLVED' } }, _count: true });
  const recent = await prisma.auditLog.findMany({
    where: { action: { notIn: ['LOGIN', 'LOGOUT', 'LOGIN_FAILED'] }, module: { notIn: ['hr', 'auth'] } },
    orderBy: { createdAt: 'desc' }, take: 12, include: { user: { select: { fullName: true } } },
  });
  const valued = stock.rows.filter((s) => s.value !== null);
  return {
    range: r, granularity: g,
    kpis: {
      productionWeight: cmp(prod.weight, prodPrev.weight),
      productionQty: cmp(prod.qty, prodPrev.qty),
      targetWeight: target.target, targetProgress: target,
      targetAchievementPct: target.achievementPct,
      targetAchievementPrevPct: targetPrev.achievementPct,
      dispatchWeight: cmp(disp.weight, dispPrev.weight),
      dispatchQty: cmp(disp.qty, dispPrev.qty),
      dispatchBatches: cmp(disp.batches, dispPrev.batches),
      onTimePct: cmp(disp.onTimePct ?? 0, dispPrev.onTimePct ?? 0),
      pendingDispatchQty: lines.reduce((a, l) => a + Math.max(0, l.pendingCustomerQty), 0),
      pendingDispatchWeight: +lines.reduce((a, l) => a + Math.max(0, l.pendingCustomerWeight || 0), 0).toFixed(1),
      openPOs: openPos.length,
      overduePOs: new Set(overdueLines.map((l) => l.poId)).size,
      overdueLines: overdueLines.length,
      inventoryValue: +valued.reduce((a, s) => a + (s.value || 0), 0).toFixed(2),
      unvaluedMaterials: stock.rows.length - valued.length,
      lowStockMaterials: stock.rows.filter((s) => ['LOW', 'OUT_OF_STOCK'].includes(s.status)).length,
      moderateStockMaterials: stock.rows.filter((s) => s.status === 'MODERATE').length,
      purchaseValue: cmp(pur.total, purPrev.total),
      consumptionKg: cmp(cons.kg, consPrev.kg),
      rejectionPct: cmp(qual.rejectionPct ?? 0, qualPrev.rejectionPct ?? 0),
      rejectedWeight: cmp(qual.rejectedWeight, qualPrev.rejectedWeight),
      activeEmployees,
      employeesByStatus: employees.map((e) => ({ status: e.status, count: e._count })),
    },
    departments: [
      { key: 'production', name: 'Production', metric: `${prod.weight.toLocaleString('en-IN')} kg`, detail: `${prod.qty} castings · ${prod.heats} heats`, status: target.target ? (target.achievementPct >= target.expectedPct * 0.95 ? 'good' : target.achievementPct >= target.expectedPct * 0.8 ? 'warn' : 'bad') : 'neutral' },
      { key: 'quality', name: 'Quality', metric: qual.rejectionPct === null ? '—' : `${qual.rejectionPct}% rejection`, detail: `${qual.inspections} inspections · ${qual.rejectedWeight} kg rejected`, status: qual.rejectionPct === null ? 'neutral' : qual.rejectionPct <= 3 ? 'good' : qual.rejectionPct <= 6 ? 'warn' : 'bad' },
      { key: 'dispatch', name: 'Dispatch', metric: `${disp.weight.toLocaleString('en-IN')} kg`, detail: `${disp.batches} batches · on-time ${disp.onTimePct ?? '—'}%`, status: disp.onTimePct === null ? 'neutral' : disp.onTimePct >= 90 ? 'good' : disp.onTimePct >= 75 ? 'warn' : 'bad' },
      { key: 'purchase', name: 'Purchase', metric: `₹${pur.total.toLocaleString('en-IN')}`, detail: `${pur.inwards} receipts${pur.unpriced ? ` · ${pur.unpriced} unpriced` : ''}`, status: 'neutral' },
      { key: 'store', name: 'Store', metric: `${stock.rows.filter((s) => ['LOW', 'OUT_OF_STOCK'].includes(s.status)).length} low-stock`, detail: `${stock.rows.length} materials tracked`, status: stock.rows.some((s) => s.status === 'OUT_OF_STOCK') ? 'bad' : stock.rows.some((s) => s.status === 'LOW') ? 'warn' : 'good' },
      { key: 'po', name: 'Orders', metric: `${openPos.length} open POs`, detail: `${new Set(overdueLines.map((l) => l.poId)).size} overdue`, status: overdueLines.length ? 'warn' : 'good' },
    ],
    trend,
    pendingActions: pending,
    alerts: Object.fromEntries(alertsBySeverity.map((a) => [a.severity, a._count])),
    recentActivity: recent.map((a) => ({ id: Number(a.id), at: a.createdAt, user: a.user?.fullName || 'System', action: a.action, entity: a.entity, entityId: a.entityId, module: a.module })),
    lowStock: stock.rows.filter((s) => ['LOW', 'OUT_OF_STOCK', 'MODERATE'].includes(s.status)).slice(0, 10),
    overdue: overdueLines.sort((a, b) => b.overdueDays - a.overdueDays).slice(0, 10),
  };
}

// ───────────────────────────── production ─────────────────────────────

/** Power BI-style cross filter: every visual is filtered by the other selections, never by its own dimension. */
function crossFilter(q, dims) {
  const sel = Object.fromEntries(Object.entries(dims).filter(([k]) => q[k] !== undefined && q[k] !== null && q[k] !== ''));
  const make = (exclude) => {
    const parts = Object.entries(sel).filter(([k]) => k !== exclude).map(([k, col]) => (col.text ? Prisma.sql`AND ${Prisma.raw(col.sql)} = ${String(q[k])}` : Prisma.sql`AND ${Prisma.raw(col.sql)} = ${Number(q[k])}`));
    return parts.length ? Prisma.join(parts, ' ') : Prisma.empty;
  };
  return { all: make(null), except: make, active: Object.keys(sel) };
}

async function production(q) {
  const r = resolveRange(q.preset, q.from, q.to);
  const g = q.granularity || autoGranularity(r);
  const cf = crossFilter(q, { itemId: { sql: 'item_id' }, customerId: { sql: 'customer_id' }, hmMm: { sql: 'hm_mm::text', text: true } });
  const f = cf.all;
  const [tot, prev, tp] = await Promise.all([productionTotals(r.from, r.to, f), productionTotals(r.prevFrom, r.prevTo, f), targetProgress(r.from, r.to)]);
  const target = tp.target;
  const trend = fillSeries(await series(Prisma.raw('reporting.fact_production'), 'date',
    Prisma.sql`SUM(weight) AS weight, SUM(good_weight) AS good_weight, SUM(qty) AS qty, SUM(CASE WHEN hm_mm = 'HM' THEN weight ELSE 0 END) AS hm, SUM(CASE WHEN hm_mm = 'MM' THEN weight ELSE 0 END) AS mm`,
    r.from, r.to, g, f), r.from, r.to, g, ['weight', 'good_weight', 'qty', 'hm', 'mm']);
  const byItem = await prisma.$queryRaw`
    SELECT item_id, item, SUM(qty) AS qty, SUM(weight) AS weight, SUM(rejected_qty) AS rejected FROM reporting.fact_production
    WHERE date BETWEEN ${r.from} AND ${r.to} ${cf.except('itemId')} GROUP BY item_id, item ORDER BY SUM(weight) DESC LIMIT 15`;
  const byCustomer = await prisma.$queryRaw`
    SELECT c.id, c.name, SUM(f.qty) AS qty, SUM(f.weight) AS weight FROM reporting.fact_production f LEFT JOIN customers c ON c.id = f.customer_id
    WHERE f.date BETWEEN ${r.from} AND ${r.to} ${cf.except('customerId')} GROUP BY c.id, c.name ORDER BY SUM(f.weight) DESC LIMIT 15`;
  const byHmMm = await prisma.$queryRaw`
    SELECT hm_mm, SUM(qty) AS qty, SUM(weight) AS weight FROM reporting.fact_production WHERE date BETWEEN ${r.from} AND ${r.to} ${cf.except('hmMm')} GROUP BY hm_mm`;
  const byHeat = await prisma.$queryRaw`
    SELECT heat_no, MIN(date) AS date, SUM(qty) AS qty, SUM(weight) AS weight, SUM(good_weight) AS good_weight, COUNT(DISTINCT item_id)::int AS items
    FROM reporting.fact_production WHERE date BETWEEN ${r.from} AND ${r.to} AND heat_no IS NOT NULL ${f} GROUP BY heat_no ORDER BY MIN(date) DESC LIMIT 30`;
  const monthly = await prisma.$queryRaw`
    SELECT date_trunc('month', date)::date AS month, SUM(weight) AS weight FROM reporting.fact_production
    WHERE date >= ${dayjs.utc(r.to).subtract(11, 'month').startOf('month').toDate()} AND date <= ${r.to} ${f} GROUP BY 1 ORDER BY 1`;
  const targets = await prisma.productionTarget.findMany({ where: { periodType: 'MONTH', mouldingType: null, periodStart: { gte: dayjs.utc(r.to).subtract(11, 'month').startOf('month').toDate() } } });
  const tmap = new Map(targets.map((t) => [ymd(t.periodStart), t.targetWeight ? num(t.targetWeight, 0) : null]));
  const pendingLines = await po.listLines({ open: 'true' });
  const pendingByHm = { HM: 0, MM: 0 };
  for (const l of pendingLines) pendingByHm[l.mouldingType] = (pendingByHm[l.mouldingType] || 0) + (l.pendingProductionWeight || 0);
  const machines = await prisma.machine.findMany({ where: { deletedAt: null, capacityKgPerDay: { not: null } } });
  const capacity = machines.length ? machines.reduce((a, m) => a + Number(m.capacityKgPerDay), 0) * r.days : null;
  const plans = await prisma.productionPlan.findMany({ where: { month: { gte: dayjs.utc(r.from).format('YYYY-MM'), lte: dayjs.utc(r.to).format('YYYY-MM') } }, include: { lines: true } });
  const plannedWeight = plans.length ? plans.reduce((a, p) => a + p.lines.reduce((s, l) => s + Number(l.plannedQty) * Number(l.unitWeight), 0), 0) : null;
  return {
    range: r, granularity: g,
    kpis: {
      weight: cmp(tot.weight, prev.weight), qty: cmp(tot.qty, prev.qty), goodWeight: cmp(tot.goodWeight, prev.goodWeight), heats: cmp(tot.heats, prev.heats),
      target, achievementPct: tp.achievementPct, targetProgress: tp,
      efficiencyPct: tot.weight ? +((tot.goodWeight / tot.weight) * 100).toFixed(1) : null,
      capacityKg: capacity, utilisationPct: capacity ? +((tot.weight / capacity) * 100).toFixed(1) : null,
      plannedWeight: plannedWeight !== null ? Math.round(plannedWeight) : null,
      pendingProductionWeight: +(pendingByHm.HM + pendingByHm.MM).toFixed(1),
      pendingProductionQty: pendingLines.reduce((a, l) => a + (l.pendingProductionQty || 0), 0),
    },
    trend,
    byItem: byItem.map((x) => ({ itemId: x.item_id, item: x.item, qty: n(x.qty), weight: n(x.weight, 1), rejected: n(x.rejected) })),
    byCustomer: byCustomer.map((x) => ({ customerId: x.id, customer: x.name || 'Unassigned', qty: n(x.qty), weight: n(x.weight, 1) })),
    byHmMm: byHmMm.map((x) => ({ type: x.hm_mm, qty: n(x.qty), weight: n(x.weight, 1) })),
    byHeat: byHeat.map((x) => ({ heatNo: x.heat_no, date: x.date, qty: n(x.qty), weight: n(x.weight, 1), goodWeight: n(x.good_weight, 1), items: x.items })),
    targetVsActual: monthly.map((m) => ({ month: ymd(m.month), actual: n(m.weight, 0), target: tmap.get(ymd(m.month)) ?? null })),
    pendingByHm,
    pendingLines: pendingLines.filter((l) => l.pendingProductionQty > 0).sort((a, b) => String(a.committedDate).localeCompare(String(b.committedDate))).slice(0, 50),
    missing: [
      ...(target === null ? [`No monthly production target is set for ${tp.label} (Production → Targets).`] : []),
      ...(target !== null && tp.missingMonths > 0 ? [`${tp.missingMonths} of ${tp.months} months in ${tp.label} have no target; only months with a target count towards completion.`] : []),
      ...(capacity === null ? ['Capacity utilisation needs machine capacity (Master Data → Machines).'] : []),
    ],
  };
}

// ───────────────────────────── quality ─────────────────────────────

/**
 * Quality explorer — Power BI-style cross-filtering over rejection records.
 * Selections: defectId, itemId, customerId, heatNo, stage, rootCause. Every visual is filtered by all the
 * other selections (not its own), so the selected bar stays visible and highlighted among its peers.
 */
async function qualityExplore(q) {
  const r = resolveRange(q.preset, q.from, q.to);
  const cf = crossFilter(q, {
    defectId: { sql: 'defect_id' }, itemId: { sql: 'item_id' }, customerId: { sql: 'customer_id' },
    heatNo: { sql: 'heat_no', text: true }, stage: { sql: 'stage', text: true }, rootCause: { sql: "COALESCE(NULLIF(TRIM(root_cause), ''), 'Not recorded')", text: true },
  });
  const base = Prisma.sql`FROM reporting.fact_rejection WHERE date BETWEEN ${r.from} AND ${r.to}`;
  const [items, defects, causes, customers, heats, stages, total] = await Promise.all([
    prisma.$queryRaw`SELECT item_id AS id, item AS label, SUM(qty) qty, SUM(weight) weight, COUNT(DISTINCT defect_id)::int defects ${base} ${cf.except('itemId')} GROUP BY item_id, item ORDER BY SUM(qty) DESC LIMIT 20`,
    prisma.$queryRaw`SELECT defect_id AS id, defect AS label, SUM(qty) qty, SUM(weight) weight, COUNT(DISTINCT item_id)::int items ${base} ${cf.except('defectId')} GROUP BY defect_id, defect ORDER BY SUM(qty) DESC LIMIT 20`,
    prisma.$queryRaw`SELECT COALESCE(NULLIF(TRIM(root_cause), ''), 'Not recorded') AS id, COALESCE(NULLIF(TRIM(root_cause), ''), 'Not recorded') AS label, SUM(qty) qty ${base} ${cf.except('rootCause')} GROUP BY 1 ORDER BY SUM(qty) DESC LIMIT 15`,
    prisma.$queryRaw`SELECT f.customer_id AS id, COALESCE(c.name, 'Unassigned') AS label, SUM(f.qty) qty FROM reporting.fact_rejection f LEFT JOIN customers c ON c.id = f.customer_id WHERE f.date BETWEEN ${r.from} AND ${r.to} ${cf.except('customerId')} GROUP BY f.customer_id, c.name ORDER BY SUM(f.qty) DESC LIMIT 15`,
    prisma.$queryRaw`SELECT heat_no AS id, heat_no AS label, SUM(qty) qty ${base} AND heat_no IS NOT NULL ${cf.except('heatNo')} GROUP BY heat_no ORDER BY SUM(qty) DESC LIMIT 15`,
    prisma.$queryRaw`SELECT stage AS id, stage AS label, SUM(qty) qty ${base} ${cf.except('stage')} GROUP BY stage ORDER BY SUM(qty) DESC`,
    prisma.$queryRaw`SELECT COALESCE(SUM(qty),0) qty, COALESCE(SUM(weight),0) weight, COUNT(*)::int records, COUNT(DISTINCT item_id)::int items, COUNT(DISTINCT defect_id)::int defects ${base} ${cf.all}`,
  ]);
  const records = await prisma.$queryRaw`
    SELECT f.date, f.inspection_id, f.inspection_no, f.item_id, f.item, c.name AS customer, f.heat_no, f.stage, f.defect_id, f.defect, f.qty, f.weight, f.unit_weight,
           f.reason, f.root_cause, f.corrective_action
    FROM reporting.fact_rejection f LEFT JOIN customers c ON c.id = f.customer_id
    WHERE f.date BETWEEN ${r.from} AND ${r.to} ${cf.all} ORDER BY f.date DESC, f.qty DESC LIMIT 300`;
  const L = (rows, extra = () => ({})) => rows.map((x) => ({ id: x.id, label: x.label, qty: n(x.qty), ...(x.weight !== undefined ? { weight: n(x.weight, 1) } : {}), ...extra(x) }));
  const t = total[0];
  return {
    range: r, selection: Object.fromEntries(cf.active.map((k) => [k, q[k]])),
    totals: { qty: n(t.qty), weight: n(t.weight, 1), records: t.records, items: t.items, defects: t.defects },
    items: L(items, (x) => ({ defects: x.defects })), defects: L(defects, (x) => ({ items: x.items })), rootCauses: L(causes),
    customers: L(customers), heats: L(heats), stages: L(stages),
    records: records.map((x) => ({
      date: x.date, inspectionId: x.inspection_id, inspectionNo: x.inspection_no, itemId: x.item_id, item: x.item, customer: x.customer, heatNo: x.heat_no, stage: x.stage,
      defectId: x.defect_id, defect: x.defect, qty: n(x.qty), weight: n(x.weight, 2), unitWeight: n(x.unit_weight, 3), reason: x.reason, rootCause: x.root_cause, correctiveAction: x.corrective_action,
    })),
  };
}

// ───────────────────────────── finance: revenue vs expenditure ─────────────────────────────
/**
 * Revenue = value of castings dispatched (bill value, else qty × PO price).
 * Expenditure = raw-material purchases (taxable value, GST excluded — it is recovered) + labour cost (staff + workers + contract).
 * Margin = revenue − expenditure. Labour is an estimate where the muster is not entered.
 */
async function financeTotals(from, to) {
  const [rev] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(COALESCE(f.sale_value, f.qty * l.po_price)), 0) AS revenue, COUNT(DISTINCT f.dispatch_id)::int AS bills, COALESCE(SUM(f.weight), 0) AS weight
    FROM reporting.fact_dispatch f LEFT JOIN customer_po_lines l ON l.id = f.po_line_id WHERE f.date BETWEEN ${from} AND ${to}`;
  const [mat] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(COALESCE(taxable_amount, qty * unit_rate, total_amount)), 0) AS material, COALESCE(SUM(gst_amount), 0) AS gst, COALESCE(SUM(freight), 0) + COALESCE(SUM(other_charges), 0) AS freight
    FROM reporting.fact_inward WHERE status = 'ACTIVE' AND date BETWEEN ${from} AND ${to}`;
  const labour = await require('./hrService').labourCostRange(from, to);
  const revenue = n(rev.revenue, 2); const material = n(mat.material, 2) + n(mat.freight, 2);
  const expenditure = +(material + labour.total).toFixed(2);
  return {
    revenue, bills: rev.bills, dispatchKg: n(rev.weight, 1), material, gstPaid: n(mat.gst, 2), labour: labour.total, labourEstimate: labour.estimate, expenditure,
    margin: +(revenue - expenditure).toFixed(2), marginPct: revenue ? +(((revenue - expenditure) / revenue) * 100).toFixed(1) : null,
    revenuePerKg: n(rev.weight) ? +(revenue / n(rev.weight)).toFixed(2) : null,
  };
}

async function finance(q) {
  const r = resolveRange(q.preset, q.from, q.to);
  const [cur, prev] = await Promise.all([financeTotals(r.from, r.to), financeTotals(r.prevFrom, r.prevTo)]);
  const start = dayjs.utc(r.to).subtract(11, 'month').startOf('month');
  const months = [];
  for (let m = start; !m.isAfter(dayjs.utc(r.to)); m = m.add(1, 'month')) months.push(m);
  const trend = [];
  for (const m of months) {
    const e = m.endOf('month').startOf('day');
    const t = await financeTotals(m.toDate(), (e.isAfter(dayjs.utc(r.to)) ? dayjs.utc(r.to) : e).toDate());
    trend.push({ date: m.format('YYYY-MM-DD'), revenue: t.revenue, material: t.material, labour: t.labour, expenditure: t.expenditure, margin: t.margin });
  }
  const byCustomer = await prisma.$queryRaw`
    SELECT f.customer_id AS id, f.customer AS label, SUM(COALESCE(f.sale_value, f.qty * l.po_price)) AS value
    FROM reporting.fact_dispatch f LEFT JOIN customer_po_lines l ON l.id = f.po_line_id WHERE f.date BETWEEN ${r.from} AND ${r.to}
    GROUP BY f.customer_id, f.customer ORDER BY 3 DESC NULLS LAST LIMIT 10`;
  const byMaterial = await prisma.$queryRaw`
    SELECT material_id AS id, material AS label, SUM(COALESCE(taxable_amount, qty * unit_rate, total_amount)) AS value
    FROM reporting.fact_inward WHERE status = 'ACTIVE' AND date BETWEEN ${r.from} AND ${r.to} GROUP BY material_id, material ORDER BY 3 DESC NULLS LAST LIMIT 10`;
  const ch = (a, b) => (b ? +(((a - b) / Math.abs(b)) * 100).toFixed(1) : null);
  return {
    range: r, current: cur, previous: prev,
    change: { revenue: ch(cur.revenue, prev.revenue), expenditure: ch(cur.expenditure, prev.expenditure), margin: ch(cur.margin, prev.margin), material: ch(cur.material, prev.material), labour: ch(cur.labour, prev.labour) },
    trend,
    byCustomer: byCustomer.map((x) => ({ id: x.id, label: x.label, value: n(x.value, 0) })),
    byMaterial: byMaterial.map((x) => ({ id: x.id, label: x.label, value: n(x.value, 0) })),
    split: [{ name: 'Raw material', value: cur.material }, { name: 'Labour', value: cur.labour }],
    notes: [
      'Revenue = dispatched value (bill value; GST excluded). Expenditure = raw-material purchases (taxable value + freight) + labour cost.',
      ...(cur.labourEstimate ? ['Labour cost includes estimates — enter HR → Monthly muster for exact figures.'] : []),
      'Power, consumables bought outside the store, and overheads are not in the ERP yet, so margin is before those costs.',
    ],
  };
}

async function quality(q) {
  const r = resolveRange(q.preset, q.from, q.to);
  const g = q.granularity || autoGranularity(r);
  const [tot, prev] = await Promise.all([qualityTotals(r.from, r.to), qualityTotals(r.prevFrom, r.prevTo)]);
  const costPerKg = await settings.get('quality.rejectionCostPerKg');
  const trend = fillSeries(await series(Prisma.raw("(SELECT * FROM (SELECT * FROM reporting.fact_quality_inspection WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) qi WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) qi"), 'date',
    Prisma.sql`SUM(inspected_qty) AS inspected, SUM(rejected_qty) AS rejected, SUM(rejected_weight) AS rejected_weight`, r.from, r.to, g), r.from, r.to, g, ['inspected', 'rejected', 'rejected_weight']);
  for (const p of trend) p.rejectionPct = p.inspected ? +((p.rejected / p.inspected) * 100).toFixed(2) : null;
  const topItems = await prisma.$queryRaw`
    SELECT item_id, item, SUM(inspected_qty) AS inspected, SUM(rejected_qty) AS rejected, SUM(rejected_weight) AS rejected_weight
    FROM (SELECT * FROM reporting.fact_quality_inspection WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) qi WHERE date BETWEEN ${r.from} AND ${r.to} GROUP BY item_id, item HAVING SUM(rejected_qty) > 0
    ORDER BY SUM(rejected_qty) DESC LIMIT 15`;
  const topDefects = await prisma.$queryRaw`
    SELECT defect_code, defect, defect_category, SUM(qty) AS qty, SUM(weight) AS weight, COUNT(*)::int AS occurrences
    FROM reporting.fact_rejection WHERE date BETWEEN ${r.from} AND ${r.to} GROUP BY defect_code, defect, defect_category ORDER BY SUM(qty) DESC LIMIT 15`;
  const rootCauses = await prisma.$queryRaw`
    SELECT COALESCE(NULLIF(TRIM(root_cause), ''), 'Not recorded') AS root_cause, SUM(qty) AS qty, COUNT(*)::int AS occurrences
    FROM reporting.fact_rejection WHERE date BETWEEN ${r.from} AND ${r.to} GROUP BY 1 ORDER BY SUM(qty) DESC LIMIT 12`;
  const byCustomer = await prisma.$queryRaw`
    SELECT c.id, c.name, SUM(f.inspected_qty) AS inspected, SUM(f.rejected_qty) AS rejected, SUM(f.rejected_weight) AS rejected_weight
    FROM (SELECT * FROM (SELECT * FROM reporting.fact_quality_inspection WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) qi WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) f LEFT JOIN customers c ON c.id = f.customer_id
    WHERE f.date BETWEEN ${r.from} AND ${r.to} GROUP BY c.id, c.name ORDER BY SUM(f.rejected_qty) DESC`;
  const byHeat = await prisma.$queryRaw`
    SELECT heat_no, SUM(inspected_qty) AS inspected, SUM(rejected_qty) AS rejected FROM (SELECT * FROM reporting.fact_quality_inspection WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) qi
    WHERE date BETWEEN ${r.from} AND ${r.to} AND heat_no IS NOT NULL GROUP BY heat_no HAVING SUM(rejected_qty) > 0 ORDER BY SUM(rejected_qty) DESC LIMIT 20`;
  const map = (x) => ({ inspected: n(x.inspected), rejected: n(x.rejected), rejectionPct: pct(x.rejected, x.inspected, 2) });
  return {
    range: r, granularity: g,
    kpis: {
      rejectionPct: cmp(tot.rejectionPct ?? 0, prev.rejectionPct ?? 0), rejectedQty: cmp(tot.rejected, prev.rejected),
      rejectedWeight: cmp(tot.rejectedWeight, prev.rejectedWeight), inspectedQty: cmp(tot.inspected, prev.inspected), inspections: tot.inspections,
      rejectionCost: costPerKg ? +(tot.rejectedWeight * Number(costPerKg)).toFixed(2) : null, costPerKg: costPerKg ?? null,
      topDefect: topDefects[0]?.defect || null,
    },
    trend,
    topItems: topItems.map((x) => ({ itemId: x.item_id, item: x.item, ...map(x), rejectedWeight: n(x.rejected_weight, 1) })),
    topDefects: topDefects.map((x) => ({ code: x.defect_code, defect: x.defect, category: x.defect_category, qty: n(x.qty), weight: n(x.weight, 1), occurrences: x.occurrences })),
    rootCauses: rootCauses.map((x) => ({ rootCause: x.root_cause, qty: n(x.qty), occurrences: x.occurrences })),
    byCustomer: byCustomer.map((x) => ({ customerId: x.id, customer: x.name || 'Unassigned', ...map(x), rejectedWeight: n(x.rejected_weight, 1) })),
    byHeat: byHeat.map((x) => ({ heatNo: x.heat_no, ...map(x) })),
    missing: costPerKg ? [] : ['Rejection cost needs a costing rate (Administration → Settings → quality.rejectionCostPerKg).'],
  };
}

// ───────────────────────────── dispatch ─────────────────────────────

async function dispatch(q) {
  const r = resolveRange(q.preset, q.from, q.to);
  const g = q.granularity || autoGranularity(r);
  const [tot, prev] = await Promise.all([dispatchTotals(r.from, r.to), dispatchTotals(r.prevFrom, r.prevTo)]);
  const trend = fillSeries(await series(Prisma.raw('reporting.fact_dispatch'), 'date', Prisma.sql`SUM(qty) AS qty, SUM(weight) AS weight, COUNT(DISTINCT dispatch_id) AS batches`, r.from, r.to, g), r.from, r.to, g, ['qty', 'weight', 'batches']);
  const perf = await series(Prisma.raw('reporting.fact_dispatch'), 'date',
    Prisma.sql`COUNT(*) FILTER (WHERE delivery_performance IN ('EARLY','ON_TIME')) AS on_time, COUNT(*) FILTER (WHERE delivery_performance = 'DELAYED') AS delayed`, r.from, r.to, g);
  const pmap = new Map(perf.map((p) => [p.date, p]));
  for (const p of trend) {
    const x = pmap.get(p.date);
    p.onTime = x?.on_time || 0;
    p.delayed = x?.delayed || 0;
    p.onTimePct = p.onTime + p.delayed ? +((p.onTime / (p.onTime + p.delayed)) * 100).toFixed(1) : null;
  }
  const byCustomer = await prisma.$queryRaw`
    SELECT customer_id, customer, SUM(qty) AS qty, SUM(weight) AS weight, COUNT(DISTINCT dispatch_id)::int AS batches,
      COUNT(*) FILTER (WHERE delivery_performance IN ('EARLY','ON_TIME'))::int AS on_time, COUNT(*) FILTER (WHERE delivery_performance <> 'NO_COMMITMENT')::int AS measured,
      AVG(delay_days) AS avg_delay
    FROM reporting.fact_dispatch WHERE date BETWEEN ${r.from} AND ${r.to} GROUP BY customer_id, customer ORDER BY SUM(weight) DESC`;
  const byItem = await prisma.$queryRaw`
    SELECT item_id, item, SUM(qty) AS qty, SUM(weight) AS weight FROM reporting.fact_dispatch WHERE date BETWEEN ${r.from} AND ${r.to}
    GROUP BY item_id, item ORDER BY SUM(weight) DESC LIMIT 15`;
  const delayed = await prisma.$queryRaw`
    SELECT dispatch_id, dispatch_no, date, customer, po_number, item, qty, committed_date, delay_days FROM reporting.fact_dispatch
    WHERE date BETWEEN ${r.from} AND ${r.to} AND delivery_performance = 'DELAYED' ORDER BY delay_days DESC LIMIT 30`;
  const lines = await po.listLines({});
  const committedInRange = lines.filter((l) => l.committedDate && l.committedDate >= r.from && l.committedDate <= r.to && l.lineState !== 'CANCELLED');
  const completedInRange = committedInRange.filter((l) => l.dispatchedQty >= l.orderQty);
  const open = lines.filter((l) => !['CLOSED', 'CANCELLED', 'FULLY_DISPATCHED'].includes(l.status));
  const batches = await prisma.dispatch.findMany({
    where: { dispatchDate: { gte: r.from, lte: r.to } }, orderBy: { dispatchDate: 'desc' }, take: 25,
    include: { customer: { select: { name: true } }, lines: { select: { qty: true, weight: true } } },
  });
  return {
    range: r, granularity: g,
    kpis: {
      qty: cmp(tot.qty, prev.qty), weight: cmp(tot.weight, prev.weight), batches: cmp(tot.batches, prev.batches),
      onTimePct: cmp(tot.onTimePct ?? 0, prev.onTimePct ?? 0), avgDelayDays: tot.avgDelayDays,
      pendingQty: open.reduce((a, l) => a + Math.max(0, l.pendingCustomerQty), 0),
      pendingWeight: +open.reduce((a, l) => a + Math.max(0, l.pendingCustomerWeight || 0), 0).toFixed(1),
      poCompletionPct: committedInRange.length ? +((completedInRange.length / committedInRange.length) * 100).toFixed(1) : null,
      overdueLines: open.filter((l) => l.overdueDays > 0).length,
    },
    trend,
    byCustomer: byCustomer.map((x) => ({ customerId: x.customer_id, customer: x.customer, qty: n(x.qty), weight: n(x.weight, 1), batches: x.batches, onTimePct: pct(x.on_time, x.measured, 1), avgDelay: x.avg_delay === null ? null : n(x.avg_delay, 1) })),
    byItem: byItem.map((x) => ({ itemId: x.item_id, item: x.item, qty: n(x.qty), weight: n(x.weight, 1) })),
    delayed: delayed.map((x) => ({ ...x, qty: n(x.qty), delayDays: Number(x.delay_days) })),
    pending: open.filter((l) => l.pendingCustomerQty > 0).sort((a, b) => (b.overdueDays || 0) - (a.overdueDays || 0)).slice(0, 50),
    batches: batches.map((b) => ({ id: b.id, dispatchNo: b.dispatchNo, date: b.dispatchDate, customer: b.customer.name, vehicleNo: b.vehicleNo, status: b.status, qty: n(b.lines.reduce((a, l) => a.plus(l.qty), D(0))), weight: n(b.lines.reduce((a, l) => a.plus(l.weight), D(0)), 1) })),
  };
}

// ───────────────────────────── purchase ─────────────────────────────

async function purchase(q) {
  const r = resolveRange(q.preset, q.from, q.to);
  const g = q.granularity || autoGranularity(r);
  const [tot, prev] = await Promise.all([purchaseTotals(r.from, r.to), purchaseTotals(r.prevFrom, r.prevTo)]);
  const trend = fillSeries(await series(Prisma.raw('material_inwards'), 'inward_date', Prisma.sql`SUM(COALESCE(total_amount,0)) AS value, SUM(qty) AS qty, COUNT(*) AS receipts`, r.from, r.to, g, Prisma.sql`AND status = 'ACTIVE'`), r.from, r.to, g, ['value', 'qty', 'receipts']);
  const byMaterial = await prisma.$queryRaw`
    SELECT m.id, m.name, u.code AS uom, SUM(i.qty) AS qty, SUM(COALESCE(i.total_amount,0)) AS value,
      CASE WHEN SUM(CASE WHEN i.unit_rate IS NOT NULL THEN i.qty END) > 0 THEN SUM(i.qty * i.unit_rate) / SUM(CASE WHEN i.unit_rate IS NOT NULL THEN i.qty END) END AS avg_rate
    FROM material_inwards i JOIN materials m ON m.id = i.material_id JOIN units_of_measure u ON u.id = m.uom_id
    WHERE i.inward_date BETWEEN ${r.from} AND ${r.to} AND i.status = 'ACTIVE' GROUP BY m.id, m.name, u.code ORDER BY SUM(COALESCE(i.total_amount,0)) DESC`;
  const byVendor = await prisma.$queryRaw`
    SELECT v.id, v.name, SUM(COALESCE(i.total_amount,0)) AS value, COUNT(*)::int AS receipts,
      COUNT(*) FILTER (WHERE i.qc_status = 'REJECTED')::int AS qc_rejected, COUNT(*) FILTER (WHERE i.qc_status IN ('ACCEPTED','PARTIAL','REJECTED'))::int AS qc_checked,
      COUNT(*) FILTER (WHERE pol.expected_date IS NOT NULL AND i.inward_date <= pol.expected_date)::int AS on_time,
      COUNT(*) FILTER (WHERE pol.expected_date IS NOT NULL)::int AS against_po
    FROM material_inwards i JOIN vendors v ON v.id = i.vendor_id LEFT JOIN purchase_order_lines pol ON pol.id = i.purchase_order_line_id
    WHERE i.inward_date BETWEEN ${r.from} AND ${r.to} AND i.status = 'ACTIVE' GROUP BY v.id, v.name ORDER BY SUM(COALESCE(i.total_amount,0)) DESC`;
  // vendor price index: vendor's avg rate vs all-vendor avg rate for the same materials
  const priceIndex = await prisma.$queryRaw`
    WITH base AS (SELECT material_id, SUM(qty*unit_rate)/NULLIF(SUM(qty),0) AS avg_rate FROM material_price_history WHERE is_active AND price_date BETWEEN ${r.from} AND ${r.to} GROUP BY material_id)
    SELECT p.vendor_id, AVG(p.unit_rate / NULLIF(b.avg_rate,0)) * 100 AS idx FROM material_price_history p JOIN base b ON b.material_id = p.material_id
    WHERE p.is_active AND p.price_date BETWEEN ${r.from} AND ${r.to} AND p.vendor_id IS NOT NULL GROUP BY p.vendor_id`;
  const idxMap = new Map(priceIndex.map((x) => [x.vendor_id, n(x.idx, 1)]));
  const purchaseOrders = await (require('./purchaseService')).listOrders({ status: 'APPROVED,PARTIALLY_RECEIVED', all: 'true' });
  const pendingInward = purchaseOrders.data.flatMap((o) => o.lines.filter((l) => D(l.pendingQty).gt(0)).map((l) => ({
    poId: o.id, poNo: o.poNo, vendor: o.vendor.name, material: l.material.name, uom: l.material.uom.code, pendingQty: n(l.pendingQty), expectedDate: l.expectedDate || o.expectedDate,
    delayedDays: (l.expectedDate || o.expectedDate) && diffDays(today(), l.expectedDate || o.expectedDate) > 0 ? diffDays(today(), l.expectedDate || o.expectedDate) : 0,
  })));
  return {
    range: r, granularity: g,
    kpis: { value: cmp(tot.total, prev.total), taxable: cmp(tot.taxable, prev.taxable), receipts: cmp(tot.inwards, prev.inwards), unpriced: tot.unpriced, pendingInwardLines: pendingInward.length, delayedInwardLines: pendingInward.filter((p) => p.delayedDays > 0).length },
    trend,
    byMaterial: byMaterial.map((x) => ({ materialId: x.id, material: x.name, uom: x.uom, qty: n(x.qty), value: n(x.value, 2), avgRate: x.avg_rate === null ? null : n(x.avg_rate, 2) })),
    byVendor: byVendor.map((x) => ({ vendorId: x.id, vendor: x.name, value: n(x.value, 2), receipts: x.receipts, qcRejectPct: pct(x.qc_rejected, x.qc_checked, 1), onTimePct: pct(x.on_time, x.against_po, 1), priceIndex: idxMap.get(x.id) ?? null })),
    pendingInward,
    notes: ['Vendor price index: 100 = average recorded purchase rate across vendors for the same materials; below 100 is cheaper.'],
  };
}

// ───────────────────────────── inventory ─────────────────────────────

async function inventoryAnalytics(q) {
  const r = resolveRange(q.preset, q.from, q.to);
  const g = q.granularity || autoGranularity(r);
  const stock = await inventory.stockList();
  const movement = fillSeries(await series(Prisma.raw('inventory_transactions'), 'txn_date',
    Prisma.sql`SUM(CASE WHEN type = 'INWARD' THEN qty ELSE 0 END) AS inward, SUM(CASE WHEN type = 'CONSUMPTION' THEN -qty ELSE 0 END) AS consumption`, r.from, r.to, g), r.from, r.to, g, ['inward', 'consumption']);
  const valueTrend = await prisma.$queryRaw`SELECT snapshot_date AS date, SUM(COALESCE(value,0)) AS value FROM stock_snapshots WHERE snapshot_date BETWEEN ${r.from} AND ${r.to} GROUP BY 1 ORDER BY 1`;
  const topConsumption = await prisma.$queryRaw`
    SELECT m.id, m.name, u.code AS uom, SUM(-t.qty) AS qty FROM inventory_transactions t JOIN materials m ON m.id = t.material_id JOIN units_of_measure u ON u.id = m.uom_id
    WHERE t.type = 'CONSUMPTION' AND t.txn_date BETWEEN ${r.from} AND ${r.to} GROUP BY m.id, m.name, u.code ORDER BY SUM(-t.qty) DESC LIMIT 12`;
  const variance = await prisma.$queryRaw`
    SELECT v.verification_no, v.verification_date, v.status, m.name, l.book_qty, l.physical_qty, l.variance
    FROM stock_verification_lines l JOIN stock_verifications v ON v.id = l.verification_id JOIN materials m ON m.id = l.material_id
    WHERE v.verification_date BETWEEN ${r.from} AND ${r.to} ORDER BY ABS(l.variance) DESC LIMIT 30`;
  // Turnover = consumption in range / average stock (from snapshots; else current stock)
  const consumptionQty = topConsumption.reduce((a, x) => a + n(x.qty), 0);
  // Receipt-level aging (FIFO assumption: remaining stock is from the most recent receipts)
  const aging = await inventoryAging();
  const valued = stock.rows.filter((s) => s.value !== null);
  return {
    range: r, granularity: g,
    kpis: {
      totalValue: +valued.reduce((a, s) => a + s.value, 0).toFixed(2),
      replacementCost: +stock.rows.reduce((a, s) => a + (s.replacementCost || 0), 0).toFixed(2),
      materials: stock.rows.length, unvalued: stock.rows.length - valued.length,
      low: stock.rows.filter((s) => s.status === 'LOW').length, outOfStock: stock.rows.filter((s) => s.status === 'OUT_OF_STOCK').length,
      moderate: stock.rows.filter((s) => s.status === 'MODERATE').length, slowMoving: stock.rows.filter((s) => s.movement === 'SLOW').length,
      fastMoving: stock.rows.filter((s) => s.movement === 'FAST').length, consumptionQty,
      kgInStock: +stock.rows.filter((s) => s.uom === 'KG').reduce((a, s) => a + Math.max(0, s.bookQty), 0).toFixed(1),
    },
    valuationMethod: stock.valuationMethod,
    stock: stock.rows,
    movement,
    valueTrend: valueTrend.map((x) => ({ date: ymd(x.date), value: n(x.value, 2) })),
    topConsumption: topConsumption.map((x) => ({ materialId: x.id, material: x.name, uom: x.uom, qty: n(x.qty) })),
    variance: variance.map((x) => ({ ...x, bookQty: n(x.book_qty), physicalQty: n(x.physical_qty), variance: n(x.variance) })),
    reorder: stock.rows.filter((s) => ['LOW', 'OUT_OF_STOCK', 'MODERATE'].includes(s.status)).map((s) => ({ ...s, requirement: s.suggestedReorder ?? s.deficit })),
    aging,
    notes: ['Aging assumes first-in-first-out consumption: the stock on hand is attributed to the most recent receipts.', `Valuation method: ${stock.valuationMethod === 'LATEST' ? 'latest recorded purchase rate' : 'weighted average of recorded purchase rates'}.`],
  };
}

async function inventoryAging() {
  const stock = await prisma.$queryRaw`SELECT material_id, SUM(qty) AS qty FROM inventory_transactions GROUP BY material_id HAVING SUM(qty) > 0`;
  const buckets = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
  const perMaterial = [];
  for (const s of stock) {
    let remaining = D(s.qty);
    const receipts = await prisma.inventoryTransaction.findMany({ where: { materialId: s.material_id, type: { in: ['INWARD', 'OPENING'] } }, orderBy: { txnDate: 'desc' }, select: { txnDate: true, qty: true } });
    if (!receipts.length) continue;
    const row = { materialId: s.material_id, '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    for (const rc of receipts) {
      if (remaining.lte(0)) break;
      const take = Prisma.Decimal.min(remaining, D(rc.qty));
      const age = diffDays(today(), rc.txnDate);
      const b = age <= 30 ? '0-30' : age <= 60 ? '31-60' : age <= 90 ? '61-90' : '90+';
      row[b] += num(take);
      remaining = remaining.minus(take);
    }
    if (remaining.gt(0)) row['90+'] += num(remaining);
    for (const k of Object.keys(buckets)) buckets[k] += row[k];
    perMaterial.push(row);
  }
  const names = new Map((await prisma.material.findMany({ select: { id: true, name: true } })).map((m) => [m.id, m.name]));
  return { buckets: Object.entries(buckets).map(([bucket, qty]) => ({ bucket, qty: +qty.toFixed(1) })), perMaterial: perMaterial.map((p) => ({ ...p, material: names.get(p.materialId) })) };
}

// ───────────────────────────── HR ─────────────────────────────

async function hrAnalytics(q, canSeeSalary) {
  const r = resolveRange(q.preset, q.from, q.to);
  const byStatus = await prisma.employee.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true });
  const byDept = await prisma.$queryRaw`SELECT COALESCE(d.name, 'Unassigned') AS department, COUNT(*)::int AS count FROM employees e LEFT JOIN departments d ON d.id = e.department_id WHERE e.deleted_at IS NULL AND e.status = 'ACTIVE' GROUP BY 1 ORDER BY 2 DESC`;
  const byDesignation = await prisma.$queryRaw`SELECT COALESCE(designation, 'Unassigned') AS designation, COUNT(*)::int AS count FROM employees WHERE deleted_at IS NULL AND status = 'ACTIVE' GROUP BY 1 ORDER BY 2 DESC`;
  const byReportType = await prisma.$queryRaw`SELECT COALESCE(report_type, 'Unassigned') AS report_type, COUNT(*)::int AS count FROM employees WHERE deleted_at IS NULL AND status = 'ACTIVE' GROUP BY 1 ORDER BY 2 DESC`;
  const attendance = await prisma.$queryRaw`
    SELECT date, COUNT(*) FILTER (WHERE status = 'PRESENT')::int AS present, COUNT(*) FILTER (WHERE status = 'HALF_DAY')::int AS half_day,
      COUNT(*) FILTER (WHERE status IN ('ABSENT','LEAVE'))::int AS absent, COALESCE(SUM(ot_hours),0) AS ot_hours
    FROM attendance WHERE date BETWEEN ${r.from} AND ${r.to} GROUP BY date ORDER BY date`;
  const marked = attendance.reduce((a, x) => a + x.present + x.half_day + x.absent, 0);
  const presentish = attendance.reduce((a, x) => a + x.present + x.half_day * 0.5, 0);
  const joined = await prisma.employee.count({ where: { joiningDate: { gte: r.from, lte: r.to } } });
  const left = await prisma.employee.count({ where: { leavingDate: { gte: r.from, lte: r.to } } });
  let salary = null;
  if (canSeeSalary) {
    const wages = await hr.wageEstimate({ from: ymd(r.from), to: ymd(r.to) });
    salary = { estimatedTotal: +wages.total.toFixed(2), employeesPaid: wages.rows.length, byReportType: Object.values(wages.rows.reduce((acc, w) => { const k = w.reportType || 'Unassigned'; acc[k] = acc[k] || { reportType: k, total: 0, employees: 0 }; acc[k].total += w.total; acc[k].employees += 1; return acc; }, {})), estimate: true };
  }
  return {
    range: r,
    kpis: {
      total: byStatus.reduce((a, x) => a + x._count, 0), active: byStatus.find((x) => x.status === 'ACTIVE')?._count || 0,
      resigned: byStatus.find((x) => x.status === 'RESIGNED')?._count || 0, joined, left,
      attendancePct: marked ? +((presentish / marked) * 100).toFixed(1) : null, otHours: +attendance.reduce((a, x) => a + n(x.ot_hours, 2), 0).toFixed(1),
    },
    byStatus: byStatus.map((x) => ({ status: x.status, count: x._count })), byDepartment: byDept, byDesignation, byReportType,
    attendance: attendance.map((x) => ({ date: ymd(x.date), present: x.present, halfDay: x.half_day, absent: x.absent, otHours: n(x.ot_hours, 1) })),
    salary,
    missing: marked ? [] : ['No attendance has been recorded in this period (HR → Attendance).'],
  };
}

// ───────────────────────────── SQPDCM ─────────────────────────────

async function sqpdcm(q) {
  const r = resolveRange(q.preset || 'thisWeek', q.from, q.to);
  const t = today();
  const lastAccident = await prisma.safetyIncident.findFirst({ where: { type: 'ACCIDENT' }, orderBy: { incidentDate: 'desc' } });
  const anySafety = await prisma.safetyIncident.count();
  const incidents = await prisma.safetyIncident.groupBy({ by: ['type'], where: { incidentDate: { gte: r.from, lte: r.to } }, _count: true });
  const nearMissToday = await prisma.safetyIncident.count({ where: { type: 'NEAR_MISS', incidentDate: t } });
  const [qual, prod, tp] = await Promise.all([qualityTotals(r.from, r.to), productionTotals(r.from, r.to), targetProgress(r.from, r.to)]);
  const target = tp.target;
  const topDefect = await prisma.$queryRaw`SELECT defect, SUM(qty) AS qty FROM reporting.fact_rejection WHERE date BETWEEN ${r.from} AND ${r.to} GROUP BY defect ORDER BY SUM(qty) DESC LIMIT 1`;
  const topItems = await prisma.$queryRaw`
    SELECT f.item_id, f.item, SUM(f.rejected_qty) AS rej_qty, SUM(f.rejected_weight) AS rej_wt,
      (SELECT r.defect FROM reporting.fact_rejection r WHERE r.item_id = f.item_id AND r.date BETWEEN ${r.from} AND ${r.to} GROUP BY r.defect ORDER BY SUM(r.qty) DESC LIMIT 1) AS top_defect,
      (SELECT r.root_cause FROM reporting.fact_rejection r WHERE r.item_id = f.item_id AND r.date BETWEEN ${r.from} AND ${r.to} AND r.root_cause IS NOT NULL GROUP BY r.root_cause ORDER BY SUM(r.qty) DESC LIMIT 1) AS root_cause
    FROM (SELECT * FROM (SELECT * FROM reporting.fact_quality_inspection WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) qi WHERE stage NOT IN ('VENDOR', 'CUSTOMER_END', 'IN_HOUSE_UNLINKED')) f WHERE f.date BETWEEN ${r.from} AND ${r.to}
    GROUP BY f.item_id, f.item HAVING SUM(f.rejected_qty) > 0 ORDER BY SUM(f.rejected_qty) DESC LIMIT 3`;
  const headers = await po.listPOs({ open: 'true' });
  const openPos = headers.filter((h) => !['CLOSED', 'CANCELLED', 'FULLY_DISPATCHED'].includes(h.status));
  const disp = await dispatchTotals(r.from, r.to);
  const cons = await consumptionTotals(r.from, r.to);
  const attendanceCount = await prisma.attendance.count({ where: { date: { gte: r.from, lte: r.to } } });
  let labourCost = null;
  if (attendanceCount) labourCost = (await hr.wageEstimate({ from: ymd(r.from), to: ymd(r.to) })).total;
  const kpis = await prisma.managementKpi.findMany({ where: { periodStart: { lte: r.to }, periodEnd: { gte: r.from } }, orderBy: { name: 'asc' } });
  const missing = [];
  if (!anySafety) missing.push('Safety: no incidents have ever been recorded — record accidents, incidents and near misses in Safety.');
  if (!qual.inspections) missing.push('Quality: no inspections in this period.');
  if (target === null) missing.push('Productivity: no production target for this period.');
  if (!attendanceCount) missing.push('Cost: labour cost per kg needs attendance for this period.');
  return {
    range: r,
    safety: {
      daysSinceLastAccident: lastAccident ? diffDays(t, lastAccident.incidentDate) : null, lastAccidentDate: lastAccident?.incidentDate || null, recordsExist: anySafety > 0,
      accidents: incidents.find((i) => i.type === 'ACCIDENT')?._count || 0, incidents: incidents.find((i) => i.type === 'INCIDENT')?._count || 0,
      nearMisses: incidents.find((i) => i.type === 'NEAR_MISS')?._count || 0, nearMissesToday: nearMissToday,
    },
    quality: {
      rejectionPct: qual.rejectionPct, topDefect: topDefect[0]?.defect || null, rejectedWeight: qual.rejectedWeight, rejectedQty: qual.rejected,
      topRejectedItems: topItems.map((x, i) => ({ rank: i + 1, item: x.item, rejQty: n(x.rej_qty), rejWeight: n(x.rej_wt, 1), topDefect: x.top_defect, rootCause: x.root_cause, shareOfProducedWeightPct: prod.weight ? +((n(x.rej_wt) / prod.weight) * 100).toFixed(2) : null })),
    },
    productivity: { totalCastings: prod.qty, heats: prod.heats, weightProduced: tp.actual, periodWeight: prod.weight, targetWeight: target, achievementPct: tp.achievementPct, expectedPct: tp.expectedPct, targetLabel: tp.label },
    delivery: { openPOs: openPos.length, dispatchesCompleted: disp.batches, overduePOs: openPos.filter((h) => h.maxOverdue > 0).length, onTimePct: disp.onTimePct },
    cost: {
      rejectedWeight: qual.rejectedWeight, goodCastingWeight: prod.goodWeight, rmConsumedKg: cons.kg,
      rmPerKgGood: prod.goodWeight ? +(cons.kg / prod.goodWeight).toFixed(3) : null,
      labourCost: labourCost !== null ? +labourCost.toFixed(2) : null,
      labourCostPerKg: labourCost !== null && prod.goodWeight ? +(labourCost / prod.goodWeight).toFixed(2) : null,
      labourIsEstimate: true,
    },
    management: kpis.map((k) => ({ ...k, achievementPct: k.target && Number(k.target) ? +((Number(k.value) / Number(k.target)) * 100).toFixed(1) : null })),
    missing,
  };
}

// ───────────────────────────── material prices (market style) ─────────────────────────────

const RANGE_DAYS = { '7D': 7, '30D': 30, '3M': 91, '6M': 182, '1Y': 365 };

function sma(values, window) {
  return values.map((_, i) => (i + 1 < window ? null : +(values.slice(i + 1 - window, i + 1).reduce((a, b) => a + b, 0) / window).toFixed(4)));
}

async function priceSeries(materialId, { range = '6M', vendorId, from, to } = {}) {
  const m = await prisma.material.findUnique({ where: { id: Number(materialId) }, include: { uom: true } });
  if (!m) throw Object.assign(new Error('Material not found'), { status: 404 });
  const end = to ? new Date(to) : today();
  const start = from ? new Date(from) : RANGE_DAYS[range] ? addDays(end, -RANGE_DAYS[range] + 1) : null;
  const where = { materialId: m.id, isActive: true, ...(vendorId ? { vendorId: Number(vendorId) } : {}), priceDate: { lte: end, ...(start ? { gte: start } : {}) } };
  const points = await prisma.materialPriceHistory.findMany({ where, orderBy: [{ priceDate: 'asc' }, { id: 'asc' }], include: { vendor: { select: { id: true, name: true } } } });
  const allTime = await prisma.materialPriceHistory.aggregate({ where: { materialId: m.id, isActive: true }, _max: { unitRate: true }, _min: { unitRate: true }, _count: true });
  // daily close (qty-weighted) for the line/area chart
  const byDay = new Map();
  for (const p of points) {
    const k = ymd(p.priceDate);
    const cur = byDay.get(k) || { date: k, qty: D(0), amount: D(0), high: null, low: null, open: null, close: null, trades: 0 };
    cur.qty = cur.qty.plus(p.qty); cur.amount = cur.amount.plus(D(p.qty).times(p.unitRate));
    const rate = Number(p.unitRate);
    cur.high = cur.high === null ? rate : Math.max(cur.high, rate); cur.low = cur.low === null ? rate : Math.min(cur.low, rate);
    if (cur.open === null) cur.open = rate; cur.close = rate; cur.trades += 1;
    byDay.set(k, cur);
  }
  const daily = [...byDay.values()].map((d) => ({ date: d.date, rate: num(d.qty.gt(0) ? d.amount.div(d.qty) : D(d.close), 4), open: d.open, high: d.high, low: d.low, close: d.close, qty: num(d.qty), trades: d.trades }));
  const closes = daily.map((d) => d.rate);
  const s3 = sma(closes, 3);
  const s5 = sma(closes, 5);
  daily.forEach((d, i) => { d.sma3 = s3[i]; d.sma5 = s5[i]; });
  // weekly / monthly OHLC candles
  const candle = (unit) => {
    const map = new Map();
    for (const p of points) {
      const k = dayjs.utc(p.priceDate).startOf(unit === 'week' ? 'isoWeek' : 'month').format('YYYY-MM-DD');
      const rate = Number(p.unitRate);
      const c = map.get(k) || { period: k, open: rate, high: rate, low: rate, close: rate, qty: 0, trades: 0 };
      c.high = Math.max(c.high, rate); c.low = Math.min(c.low, rate); c.close = rate; c.qty += Number(p.qty); c.trades += 1;
      map.set(k, c);
    }
    return [...map.values()];
  };
  const rates = points.map((p) => Number(p.unitRate));
  const qtySum = points.reduce((a, p) => a.plus(p.qty), D(0));
  const wavg = qtySum.gt(0) ? num(points.reduce((a, p) => a.plus(D(p.qty).times(p.unitRate)), D(0)).div(qtySum), 4) : null;
  const first = points[0];
  const last = points[points.length - 1];
  const previous = points.length > 1 ? points[points.length - 2] : last ? await prisma.materialPriceHistory.findFirst({ where: { materialId: m.id, isActive: true, priceDate: { lt: last.priceDate } }, orderBy: { priceDate: 'desc' } }) : null;
  const vendorRows = await prisma.$queryRaw`
    SELECT v.id, v.name, COUNT(*)::int AS purchases, SUM(p.qty) AS qty, SUM(p.qty*p.unit_rate)/NULLIF(SUM(p.qty),0) AS avg_rate, MIN(p.unit_rate) AS low, MAX(p.unit_rate) AS high,
      (ARRAY_AGG(p.unit_rate ORDER BY p.price_date DESC, p.id DESC))[1] AS last_rate, MAX(p.price_date) AS last_date
    FROM material_price_history p JOIN vendors v ON v.id = p.vendor_id
    WHERE p.material_id = ${m.id} AND p.is_active AND p.price_date <= ${end} ${start ? Prisma.sql`AND p.price_date >= ${start}` : Prisma.empty}
    GROUP BY v.id, v.name ORDER BY avg_rate ASC`;
  const vendorSeries = {};
  for (const p of points) {
    if (!p.vendor) continue;
    (vendorSeries[p.vendor.name] = vendorSeries[p.vendor.name] || []).push({ date: ymd(p.priceDate), rate: Number(p.unitRate) });
  }
  return {
    material: { id: m.id, name: m.name, code: m.code, uom: m.uom.code },
    range, from: start ? ymd(start) : points[0] ? ymd(points[0].priceDate) : null, to: ymd(end),
    label: 'Recorded purchase price (internal purchase history, excluding GST) — not a live market price',
    stats: {
      latest: last ? Number(last.unitRate) : null, latestDate: last?.priceDate || null, latestVendor: last?.vendor?.name || null,
      previous: previous ? Number(previous.unitRate) : null,
      change: last && previous ? +(Number(last.unitRate) - Number(previous.unitRate)).toFixed(4) : null,
      changePct: last && previous && Number(previous.unitRate) ? +(((Number(last.unitRate) - Number(previous.unitRate)) / Number(previous.unitRate)) * 100).toFixed(2) : null,
      periodChangePct: first && last && Number(first.unitRate) ? +(((Number(last.unitRate) - Number(first.unitRate)) / Number(first.unitRate)) * 100).toFixed(2) : null,
      high: rates.length ? Math.max(...rates) : null, low: rates.length ? Math.min(...rates) : null,
      average: rates.length ? +(rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(4) : null, weightedAverage: wavg,
      allTimeHigh: allTime._max.unitRate !== null ? Number(allTime._max.unitRate) : null, allTimeLow: allTime._min.unitRate !== null ? Number(allTime._min.unitRate) : null,
      purchases: points.length, totalQty: num(qtySum), allTimePurchases: allTime._count,
    },
    daily, weekly: candle('week'), monthly: candle('month'),
    vendors: vendorRows.map((v) => ({ vendorId: v.id, vendor: v.name, purchases: v.purchases, qty: n(v.qty), avgRate: n(v.avg_rate, 4), low: n(v.low, 4), high: n(v.high, 4), lastRate: n(v.last_rate, 4), lastDate: v.last_date })),
    vendorSeries,
    transactions: points.slice(-100).reverse().map((p) => ({ id: p.id, date: p.priceDate, vendor: p.vendor?.name || null, qty: p.qty, rate: p.unitRate, previousRate: p.previousRate, changePct: p.changePct, invoiceNo: p.invoiceNo, landedCost: p.landedCost })),
  };
}

/** Watch-list: every material with latest price, change vs previous, 30-day change and sparkline. */
async function priceOverview() {
  const mats = await prisma.material.findMany({ where: { deletedAt: null }, include: { uom: true }, orderBy: { name: 'asc' } });
  const since = addDays(today(), -180);
  const hist = await prisma.materialPriceHistory.findMany({ where: { isActive: true }, orderBy: [{ priceDate: 'asc' }, { id: 'asc' }], select: { materialId: true, priceDate: true, unitRate: true } });
  const byMat = new Map();
  for (const h of hist) (byMat.get(h.materialId) || byMat.set(h.materialId, []).get(h.materialId)).push(h);
  const d30 = addDays(today(), -30);
  return mats.map((m) => {
    const h = byMat.get(m.id) || [];
    const last = h[h.length - 1];
    const prev = h[h.length - 2];
    const base30 = [...h].reverse().find((x) => x.priceDate <= d30) || h[0];
    return {
      materialId: m.id, material: m.name, code: m.code, uom: m.uom.code, purchases: h.length,
      latest: last ? Number(last.unitRate) : null, latestDate: last?.priceDate || null,
      changePct: last && prev && Number(prev.unitRate) ? +(((Number(last.unitRate) - Number(prev.unitRate)) / Number(prev.unitRate)) * 100).toFixed(2) : null,
      change30Pct: last && base30 && base30 !== last && Number(base30.unitRate) ? +(((Number(last.unitRate) - Number(base30.unitRate)) / Number(base30.unitRate)) * 100).toFixed(2) : null,
      high: h.length ? Math.max(...h.map((x) => Number(x.unitRate))) : null, low: h.length ? Math.min(...h.map((x) => Number(x.unitRate))) : null,
      spark: h.filter((x) => x.priceDate >= since).map((x) => ({ d: ymd(x.priceDate), v: Number(x.unitRate) })),
    };
  });
}

module.exports = { productionTotals, qualityTotals, dispatchTotals, purchaseTotals, consumptionTotals, management, production, quality, qualityExplore, finance, financeTotals, dispatch, purchase, inventory: inventoryAnalytics, hr: hrAnalytics, sqpdcm, priceSeries, priceOverview, inventoryAging };
