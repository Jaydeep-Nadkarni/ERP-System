'use strict';
/**
 * Period comparison — any two periods (days, months, years or custom ranges) side by side:
 * every KPI with the change, per-day rates (so a 28-day month compares fairly with a 31-day one),
 * what moved (items, customers, defects, materials), a day-by-day / month-by-month overlay and
 * plain-language findings. Sections the user is not permitted to see are left out.
 */
const { prisma } = require('../config/prisma');
const { hasPermission } = require('../middleware/auth');
const { badRequest } = require('../utils/errors');
const { num } = require('../utils/decimal');
const { dayjs } = require('../utils/dates');
const a = require('./analyticsService');

const n = (v, dp = 3) => (v === null || v === undefined ? 0 : num(v, dp));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && dayjs.utc(v).isValid();

function period(from, to, label) {
  if (!isDate(from) || !isDate(to)) throw badRequest('Both periods need a from and to date (YYYY-MM-DD)');
  const f = dayjs.utc(from); const t = dayjs.utc(to);
  if (t.isBefore(f)) throw badRequest('A period ends before it starts');
  if (t.diff(f, 'day') > 3700) throw badRequest('A period can be at most ten years');
  return { from: f.toDate(), to: t.toDate(), fromIso: f.format('YYYY-MM-DD'), toIso: t.format('YYYY-MM-DD'), days: t.diff(f, 'day') + 1, label: label || describe(f, t) };
}
function describe(f, t) {
  if (f.isSame(t, 'day')) return f.format('D MMM YYYY');
  if (f.date() === 1 && t.isSame(f.endOf('month'), 'day')) return f.format('MMM YYYY');
  if (f.format('MM-DD') === '01-01' && t.format('MM-DD') === '12-31' && f.year() === t.year()) return String(f.year());
  if (f.format('MM-DD') === '04-01' && t.format('MM-DD') === '03-31' && t.year() === f.year() + 1) return `FY ${f.year()}-${String(t.year()).slice(2)}`;
  return `${f.format('D MMM YY')} – ${t.format('D MMM YY')}`;
}

/** Breakdown rows for both periods, joined by id. */
async function breakdown(sqlFn, A, B, limit = 12) {
  const [ra, rb] = await Promise.all([sqlFn(A.from, A.to), sqlFn(B.from, B.to)]);
  const map = new Map();
  ra.forEach((r) => map.set(String(r.id), { id: r.id, label: r.label, a: n(r.value, 2), b: 0 }));
  rb.forEach((r) => { const x = map.get(String(r.id)) || { id: r.id, label: r.label, a: 0, b: 0 }; x.b = n(r.value, 2); map.set(String(r.id), x); });
  const rows = [...map.values()].map((x) => ({ ...x, delta: +(x.b - x.a).toFixed(2), deltaPct: x.a ? +(((x.b - x.a) / Math.abs(x.a)) * 100).toFixed(1) : null }));
  rows.sort((p, q) => Math.max(q.a, q.b) - Math.max(p.a, p.b));
  return rows.slice(0, limit);
}

async function overlay(A, B) {
  const g = Math.max(A.days, B.days) > 92 ? 'month' : 'day';
  const q = (from, to) => prisma.$queryRaw`
    WITH p AS (SELECT date_trunc(${g}, date)::date AS b, SUM(weight) w FROM reporting.fact_production WHERE date BETWEEN ${from} AND ${to} GROUP BY 1),
         d AS (SELECT date_trunc(${g}, date)::date AS b, SUM(weight) w FROM reporting.fact_dispatch WHERE date BETWEEN ${from} AND ${to} GROUP BY 1),
         r AS (SELECT date_trunc(${g}, date)::date AS b, SUM(qty) q FROM reporting.fact_rejection WHERE date BETWEEN ${from} AND ${to} AND stage NOT IN ('VENDOR','CUSTOMER_END','IN_HOUSE_UNLINKED') GROUP BY 1)
    SELECT COALESCE(p.b, d.b, r.b) AS b, COALESCE(p.w,0) production, COALESCE(d.w,0) dispatch, COALESCE(r.q,0) rejected
    FROM p FULL JOIN d ON d.b = p.b FULL JOIN r ON r.b = COALESCE(p.b, d.b)`;
  const [ra, rb] = await Promise.all([q(A.from, A.to), q(B.from, B.to)]);
  const idx = (P, rows) => {
    const start = dayjs.utc(P.from).startOf(g);
    const m = new Map();
    rows.forEach((r) => m.set(dayjs.utc(r.b).diff(start, g), r));
    return m;
  };
  const ma = idx(A, ra); const mb = idx(B, rb);
  const len = Math.max(dayjs.utc(A.to).startOf(g).diff(dayjs.utc(A.from).startOf(g), g), dayjs.utc(B.to).startOf(g).diff(dayjs.utc(B.from).startOf(g), g)) + 1;
  const out = [];
  for (let i = 0; i < len; i += 1) {
    const x = ma.get(i); const y = mb.get(i);
    const la = dayjs.utc(A.from).startOf(g).add(i, g); const lb = dayjs.utc(B.from).startOf(g).add(i, g);
    out.push({
      idx: i + 1, label: g === 'month' ? `M${i + 1}` : `Day ${i + 1}`,
      labelA: la.isAfter(dayjs.utc(A.to)) ? null : la.format(g === 'month' ? 'MMM YY' : 'D MMM'), labelB: lb.isAfter(dayjs.utc(B.to)) ? null : lb.format(g === 'month' ? 'MMM YY' : 'D MMM'),
      productionA: x ? n(x.production, 1) : 0, productionB: y ? n(y.production, 1) : 0,
      dispatchA: x ? n(x.dispatch, 1) : 0, dispatchB: y ? n(y.dispatch, 1) : 0,
      rejectedA: x ? n(x.rejected, 0) : 0, rejectedB: y ? n(y.rejected, 0) : 0,
    });
  }
  return { granularity: g, rows: out };
}

async function compare(q, user) {
  const A = period(q.aFrom, q.aTo, q.aLabel);
  const B = period(q.bFrom, q.bTo, q.bLabel);
  const can = (p) => hasPermission(user, p);
  const seeProd = can('production.view') || can('analytics.view');
  const seeQual = can('quality.view') || can('analytics.view');
  const seeDisp = can('dispatch.view') || can('analytics.view');
  const seePur = can('purchase.view') || can('analytics.view');
  const seeInv = can('inventory.view') || can('analytics.view');
  const seeFin = can('finance.view');
  const seeLab = can('hr.salary.view');

  const both = (fn) => Promise.all([fn(A.from, A.to), fn(B.from, B.to)]);
  const [prod, qual, disp, pur, cons, fin, lab] = await Promise.all([
    seeProd ? both(a.productionTotals) : null,
    seeQual ? both(a.qualityTotals) : null,
    seeDisp ? both(a.dispatchTotals) : null,
    seePur ? both(a.purchaseTotals) : null,
    seeInv ? both(a.consumptionTotals) : null,
    seeFin ? both(a.financeTotals) : null,
    !seeFin && seeLab ? both((f, t) => require('./hrService').labourCostRange(f, t)) : null,
  ]);

  const metrics = [];
  const add = (group, key, label, va, vb, o = {}) => {
    if (va === null || va === undefined || vb === null || vb === undefined) return;
    const m = { group, key, label, a: va, b: vb, unit: o.unit || '', dp: o.dp ?? 0, goodWhen: o.goodWhen || 'up', delta: +(vb - va).toFixed(4), deltaPct: va ? +(((vb - va) / Math.abs(va)) * 100).toFixed(1) : null };
    if (o.perDay) { m.aPerDay = +(va / A.days).toFixed(2); m.bPerDay = +(vb / B.days).toFixed(2); m.perDayPct = m.aPerDay ? +(((m.bPerDay - m.aPerDay) / Math.abs(m.aPerDay)) * 100).toFixed(1) : null; }
    metrics.push(m);
  };
  if (prod) {
    const [x, y] = prod;
    add('Production', 'goodWeight', 'Good casting weight', x.weight, y.weight, { unit: 'kg', perDay: true });
    add('Production', 'castings', 'Castings produced', x.qty, y.qty, { unit: 'pcs', perDay: true });
    add('Production', 'goodQty', 'Good castings', x.goodQty, y.goodQty, { unit: 'pcs', perDay: true });
    add('Production', 'heats', 'Heats poured', x.heats, y.heats, { perDay: true });
    add('Production', 'avgCasting', 'Average good casting weight', x.goodQty ? x.weight / x.goodQty : 0, y.goodQty ? y.weight / y.goodQty : 0, { unit: 'kg', dp: 2, goodWhen: 'neutral' });
  }
  if (qual) {
    const [x, y] = qual;
    add('Quality', 'inspected', 'Castings inspected', x.inspected, y.inspected, { unit: 'pcs', perDay: true, goodWhen: 'neutral' });
    add('Quality', 'rejected', 'Castings rejected', x.rejected, y.rejected, { unit: 'pcs', perDay: true, goodWhen: 'down' });
    add('Quality', 'rejectionPct', 'In-house rejection %', x.rejectionPct ?? 0, y.rejectionPct ?? 0, { unit: '%', dp: 2, goodWhen: 'down' });
    add('Quality', 'rejectedWeight', 'Rejected weight', x.rejectedWeight, y.rejectedWeight, { unit: 'kg', goodWhen: 'down' });
  }
  if (disp) {
    const [x, y] = disp;
    add('Dispatch', 'weight', 'Dispatched weight', x.weight, y.weight, { unit: 'kg', perDay: true });
    add('Dispatch', 'qty', 'Castings dispatched', x.qty, y.qty, { unit: 'pcs', perDay: true });
    add('Dispatch', 'batches', 'Dispatch batches', x.batches, y.batches, { perDay: true, goodWhen: 'neutral' });
    if (x.onTimePct !== null && y.onTimePct !== null) add('Dispatch', 'onTime', 'On-time delivery', x.onTimePct, y.onTimePct, { unit: '%', dp: 1 });
    add('Dispatch', 'delay', 'Average delay', x.avgDelayDays, y.avgDelayDays, { unit: 'days', dp: 1, goodWhen: 'down' });
  }
  if (fin) {
    const [x, y] = fin;
    add('Money', 'revenue', 'Revenue (dispatched value)', x.revenue, y.revenue, { unit: '₹', perDay: true });
    add('Money', 'material', 'Raw-material purchases', x.material, y.material, { unit: '₹', perDay: true, goodWhen: 'down' });
    add('Money', 'labour', 'Labour cost', x.labour, y.labour, { unit: '₹', perDay: true, goodWhen: 'down' });
    add('Money', 'expenditure', 'Total expenditure', x.expenditure, y.expenditure, { unit: '₹', perDay: true, goodWhen: 'down' });
    add('Money', 'margin', 'Margin (before overheads)', x.margin, y.margin, { unit: '₹' });
    if (x.marginPct !== null && y.marginPct !== null) add('Money', 'marginPct', 'Margin %', x.marginPct, y.marginPct, { unit: '%', dp: 1 });
    if (x.revenuePerKg && y.revenuePerKg) add('Money', 'revenuePerKg', 'Revenue per kg dispatched', x.revenuePerKg, y.revenuePerKg, { unit: '₹', dp: 2 });
    const lpk = (f, p) => (p ? f.labour / p.weight : 0);
    if (prod && prod[0].weight && prod[1].weight) add('Money', 'labourPerKg', 'Labour cost per kg good casting', lpk(x, prod[0]), lpk(y, prod[1]), { unit: '₹', dp: 2, goodWhen: 'down' });
  } else if (lab) {
    add('Money', 'labour', 'Labour cost', lab[0].total, lab[1].total, { unit: '₹', perDay: true, goodWhen: 'down' });
  }
  if (pur && !fin) {
    add('Purchase', 'purchase', 'Purchase value (incl. GST)', pur[0].total, pur[1].total, { unit: '₹', perDay: true, goodWhen: 'neutral' });
  }
  if (pur) add('Purchase', 'inwards', 'Material inwards', pur[0].inwards, pur[1].inwards, { goodWhen: 'neutral' });
  if (cons) add('Store', 'consumption', 'Material consumed (kg)', cons[0].kg, cons[1].kg, { unit: 'kg', perDay: true, goodWhen: 'neutral' });
  if (cons && prod && prod[0].weight && prod[1].weight && cons[0].kg && cons[1].kg) add('Store', 'yield', 'Good castings per kg consumed', prod[0].weight / cons[0].kg, prod[1].weight / cons[1].kg, { dp: 3 });

  const breakdowns = {};
  const jobs = [];
  if (seeProd) jobs.push(breakdown((f, t) => prisma.$queryRaw`SELECT item_id AS id, item AS label, SUM(weight) AS value FROM reporting.fact_production WHERE date BETWEEN ${f} AND ${t} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 40`, A, B, 15).then((r) => { breakdowns.productionByItem = { title: 'Production by item', unit: 'kg', goodWhen: 'up', rows: r }; }));
  if (seeQual) {
    jobs.push(breakdown((f, t) => prisma.$queryRaw`SELECT defect_id AS id, defect AS label, SUM(qty) AS value FROM reporting.fact_rejection WHERE date BETWEEN ${f} AND ${t} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 40`, A, B, 12).then((r) => { breakdowns.rejectionByDefect = { title: 'Rejections by defect', unit: 'pcs', goodWhen: 'down', rows: r }; }));
    jobs.push(breakdown((f, t) => prisma.$queryRaw`SELECT item_id AS id, item AS label, SUM(qty) AS value FROM reporting.fact_rejection WHERE date BETWEEN ${f} AND ${t} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 40`, A, B, 12).then((r) => { breakdowns.rejectionByItem = { title: 'Rejections by item', unit: 'pcs', goodWhen: 'down', rows: r }; }));
  }
  if (seeDisp) {
    jobs.push(breakdown((f, t) => prisma.$queryRaw`SELECT customer_id AS id, customer AS label, SUM(weight) AS value FROM reporting.fact_dispatch WHERE date BETWEEN ${f} AND ${t} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 40`, A, B, 12).then((r) => { breakdowns.dispatchByCustomer = { title: 'Dispatch by customer', unit: 'kg', goodWhen: 'up', rows: r }; }));
  }
  if (seeFin) {
    jobs.push(breakdown((f, t) => prisma.$queryRaw`SELECT f.customer_id AS id, f.customer AS label, SUM(COALESCE(f.sale_value, f.qty * l.po_price)) AS value FROM reporting.fact_dispatch f LEFT JOIN customer_po_lines l ON l.id = f.po_line_id WHERE f.date BETWEEN ${f} AND ${t} GROUP BY 1, 2 ORDER BY 3 DESC NULLS LAST LIMIT 40`, A, B, 12).then((r) => { breakdowns.revenueByCustomer = { title: 'Revenue by customer', unit: '₹', goodWhen: 'up', rows: r }; }));
  }
  if (seePur) {
    jobs.push(breakdown((f, t) => prisma.$queryRaw`SELECT material_id AS id, material AS label, SUM(COALESCE(taxable_amount, qty * unit_rate, total_amount)) AS value FROM reporting.fact_inward WHERE status = 'ACTIVE' AND date BETWEEN ${f} AND ${t} GROUP BY 1, 2 ORDER BY 3 DESC NULLS LAST LIMIT 40`, A, B, 12).then((r) => { breakdowns.purchaseByMaterial = { title: 'Purchase by material', unit: '₹', goodWhen: 'neutral', rows: r }; }));
  }
  if (seeInv) {
    jobs.push(breakdown((f, t) => prisma.$queryRaw`SELECT material_id AS id, material AS label, SUM(qty) AS value FROM reporting.fact_consumption WHERE status = 'ACTIVE' AND date BETWEEN ${f} AND ${t} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 40`, A, B, 12).then((r) => { breakdowns.consumptionByMaterial = { title: 'Consumption by material', unit: '', goodWhen: 'neutral', rows: r }; }));
  }
  await Promise.all(jobs);

  return { a: A, b: B, sameLength: A.days === B.days, metrics, breakdowns, overlay: seeProd || seeDisp ? await overlay(A, B) : null, findings: findings(A, B, metrics, breakdowns) };
}

/** Plain-language findings from the numbers (rules, not AI). */
function findings(A, B, metrics, bd) {
  const out = [];
  const fmt = (v, unit, dp = 0) => `${unit === '₹' ? '₹' : ''}${Number(v).toLocaleString('en-IN', { maximumFractionDigits: dp })}${unit && unit !== '₹' ? (unit === '%' ? '%' : ` ${unit}`) : ''}`;
  if (A.days !== B.days) out.push({ tone: 'info', text: `The periods have different lengths (${A.days} vs ${B.days} days) — use the per-day columns for a fair comparison.` });
  const sig = metrics.filter((m) => m.deltaPct !== null && Math.abs(A.days === B.days ? m.deltaPct : (m.perDayPct ?? m.deltaPct)) >= 10 && m.goodWhen !== 'neutral' && m.unit !== '%');
  sig.sort((x, y) => Math.abs(y.perDayPct ?? y.deltaPct) - Math.abs(x.perDayPct ?? x.deltaPct));
  sig.slice(0, 6).forEach((m) => {
    const ch = A.days === B.days || m.perDayPct === undefined ? m.deltaPct : m.perDayPct;
    const better = (ch > 0) === (m.goodWhen === 'up');
    out.push({ tone: better ? 'good' : 'bad', text: `${m.label} ${ch > 0 ? 'rose' : 'fell'} ${Math.abs(ch)}%${A.days !== B.days && m.perDayPct !== undefined ? ' per day' : ''} (${fmt(m.a, m.unit, m.dp)} → ${fmt(m.b, m.unit, m.dp)}).` });
  });
  metrics.filter((m) => m.unit === '%' && Math.abs(m.delta) >= 0.5 && m.goodWhen !== 'neutral').forEach((m) => {
    const better = (m.delta > 0) === (m.goodWhen === 'up');
    out.push({ tone: better ? 'good' : 'bad', text: `${m.label} moved ${m.delta > 0 ? 'up' : 'down'} ${Math.abs(m.delta).toFixed(m.dp)} points (${m.a.toFixed(m.dp)}% → ${m.b.toFixed(m.dp)}%).` });
  });
  const mover = (b, what) => {
    if (!b?.rows?.length) return;
    const up = [...b.rows].sort((x, y) => y.delta - x.delta)[0];
    const down = [...b.rows].sort((x, y) => x.delta - y.delta)[0];
    if (up && up.delta > 0) out.push({ tone: b.goodWhen === 'down' ? 'bad' : b.goodWhen === 'up' ? 'good' : 'info', text: `${what}: ${up.label} increased the most (+${fmt(up.delta, b.unit)}).` });
    if (down && down.delta < 0) out.push({ tone: b.goodWhen === 'down' ? 'good' : b.goodWhen === 'up' ? 'bad' : 'info', text: `${what}: ${down.label} dropped the most (${fmt(down.delta, b.unit)}).` });
    const newOnes = b.rows.filter((r) => !r.a && r.b).map((r) => r.label);
    if (newOnes.length) out.push({ tone: 'info', text: `${what}: new in the second period — ${newOnes.slice(0, 4).join(', ')}${newOnes.length > 4 ? '…' : ''}.` });
  };
  mover(bd.productionByItem, 'Production');
  mover(bd.rejectionByDefect, 'Defects');
  mover(bd.dispatchByCustomer, 'Customers');
  if (!out.length) out.push({ tone: 'info', text: 'No significant change (under 10%) between the two periods.' });
  return out;
}

module.exports = { compare };
