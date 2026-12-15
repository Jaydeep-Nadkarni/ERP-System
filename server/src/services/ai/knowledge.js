'use strict';
/**
 * Retrieval layer (the "R" in RAG) for the AI assistant.
 *
 *  - Schema catalog: every reporting view with a business description, its columns (read live from
 *    information_schema) and the permissions needed to see it. Ranked against the question with BM25
 *    so the model only sees the relevant views.
 *  - Document corpus: docs/*.md split into heading-based chunks (business rules, user guide, …), BM25 ranked.
 *  - Entity grounding: customer / item / material / vendor names in the question are matched against
 *    master data so generated SQL filters on exact stored names.
 */
const fs = require('fs');
const path = require('path');
const { hasPermission } = require('../../middleware/auth');
const { internalQuery } = require('./readonlyDb');
const logger = require('../../config/logger');

const ANY = null;
const VIEWS = {
  dim_date: { perms: ANY, desc: 'Calendar dimension: date, year, month, month_label, quarter, iso_week, weekday, financial_year (Indian FY Apr–Mar, e.g. 2026-27).' },
  dim_customer: { perms: ['masters.view', 'po.view', 'dispatch.view', 'analytics.view'], desc: 'Customers master: customer_id, code, name, city, state, active.' },
  dim_vendor: { perms: ['purchase.view', 'masters.view', 'analytics.view'], desc: 'Vendors / suppliers master with payment terms and rating.' },
  dim_material: { perms: ['inventory.view', 'purchase.view', 'masters.view', 'analytics.view'], desc: 'Raw materials master (scrap, pig iron, ferro alloys, sand, resin …): category, uom, min_stock, reorder_target, urgency.' },
  dim_item: { perms: ['masters.view', 'production.view', 'po.view', 'dispatch.view', 'analytics.view'], desc: 'Casting items (parts) master: customer, unit_weight kg, qty_per_box, box_weight, rr_weight (runner/riser), pouring_weight, mold_type, core details, hm_mm (HM = hand moulding, MM = machine moulding).' },
  material_stock: { perms: ['inventory.view', 'analytics.view'], desc: 'CURRENT stock per material: on-hand quantity, value, min stock, shortage. Use for "how much X do we have", low stock, stock value.' },
  fact_inventory_txn: { perms: ['inventory.view', 'analytics.view'], desc: 'Inventory ledger: every stock movement (type = OPENING, INWARD, CONSUMPTION, ADJUSTMENT, TRANSFER, REVERSAL …) with qty (+in / -out), unit_rate, value, location, heat.' },
  fact_inward: { perms: ['purchase.view', 'prices.view', 'analytics.view'], desc: 'Material inward / goods receipt (RM INWARD): vendor, material, qty, unit_rate, taxable_amount, GST, freight, total_amount, landed_unit_cost, payment_status, qc_status.' },
  fact_consumption: { perms: ['inventory.view', 'production.view', 'analytics.view'], desc: 'Raw material consumption (issued to melting / heats): material, qty, heat_no, purpose.' },
  fact_price_history: { perms: ['prices.view', 'purchase.view', 'analytics.view'], desc: 'Material purchase price history per vendor: unit_rate, previous_rate, change_pct, landed_cost. Use for price trends.' },
  fact_production: { perms: ['production.view', 'analytics.view'], desc: 'Approved production (castings poured): date, shift, heat_no, item, customer_id, qty (castings poured), unit_weight, weight (kg of GOOD castings = (qty − rejected) × unit weight; use this for any production weight), hm_mm, rejected_qty, good_qty, good_weight (= weight), gross_weight (all castings incl. rejected, only if asked).' },
  fact_quality_inspection: { perms: ['quality.view', 'analytics.view'], desc: 'Quality inspections: item, heat, stage, inspected_qty, accepted_qty, rejected_qty, rejected_weight, rejection_pct.' },
  fact_rejection: { perms: ['quality.view', 'analytics.view'], desc: 'Rejections by defect: defect_code, defect (e.g. blow hole, sand inclusion, shrinkage), defect_category, qty, weight, reason, root_cause, item.' },
  fact_dispatch: { perms: ['dispatch.view', 'po.view', 'analytics.view'], desc: 'Dispatch lines to customers: dispatch_no, date, customer, po_number, item, qty, weight, vehicle_no, invoice_no, committed_date, delay_days, delivery_performance (EARLY / ON_TIME / DELAYED / NO_COMMITMENT).' },
  po_line_status: { perms: ['po.view', 'dispatch.view', 'production.view', 'analytics.view'], desc: 'Customer PO lines with live progress: customer, item, po_number, po_date, ordered qty, produced, dispatched, pending production / pending dispatch qty and weight, committed_date, status (OPEN, PARTIAL, CLOSED, SHORT_CLOSED, CANCELLED).' },
  pending_production: { perms: ['production.view', 'po.view', 'analytics.view'], desc: 'Open PO lines still to be produced: hm_mm, customer, item, po_number, po_month, committed_date, pending_production_qty, pending_production_weight.' },
  safety_incidents: { perms: ['safety.view', 'analytics.view'], desc: 'Safety incidents: date, type, severity, location.' },
  hr_employee_summary: { perms: ['hr.view'], desc: 'Employee headcount data WITHOUT names or pay: employee_code, designation, department, report_type, salary_type, status, joining/leaving date.' },
  hr_attendance_summary: { perms: ['hr.view'], desc: 'Daily attendance counts per department_id and status, with total OT hours.' },
  mv_monthly_summary: { perms: ['analytics.view'], desc: 'Pre-aggregated monthly summary; `month` is the LAST day of the month and it can lag by up to 30 minutes. Use ONLY for long multi-month trends; for exact current figures query the fact_* views instead.' },
};

/* ------------------------------------------------------------------ BM25 */
const STOP = new Set('the a an of to in for on and or is are was were be by with what which how many much show me list give all from at this that it our we do does did per vs'.split(' '));
const SYN = { castings: 'production', casting: 'production', produced: 'production', poured: 'production', melt: 'heat', sent: 'dispatch', shipped: 'dispatch', delivered: 'dispatch', delivery: 'dispatch', late: 'delayed', delay: 'delayed', reject: 'rejection', rejected: 'rejection', defects: 'defect', scrap: 'material', supplier: 'vendor', suppliers: 'vendor', bought: 'inward', purchased: 'inward', purchase: 'inward', price: 'rate', cost: 'rate', stock: 'stock', inventory: 'stock', order: 'po', orders: 'po', pending: 'pending', employees: 'employee', staff: 'employee', headcount: 'employee', attendance: 'attendance', overtime: 'ot', accident: 'safety', injury: 'safety', parts: 'item', part: 'item', clients: 'customer', client: 'customer', customers: 'customer' };
function tokens(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9_ ]+/g, ' ').split(/[\s_]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .flatMap((t) => (SYN[t] ? [t, SYN[t]] : [t]))
    .map((t) => t.replace(/(ies)$/, 'y').replace(/(?<=[a-z]{3})s$/, ''));
}
class BM25 {
  constructor(docs, k1 = 1.4, b = 0.75) {
    this.docs = docs.map((d) => ({ ...d, toks: tokens(d.text) }));
    this.k1 = k1; this.b = b;
    this.avg = this.docs.reduce((s, d) => s + d.toks.length, 0) / Math.max(1, this.docs.length);
    this.df = new Map();
    for (const d of this.docs) for (const t of new Set(d.toks)) this.df.set(t, (this.df.get(t) || 0) + 1);
  }
  search(query, k = 5, filter = () => true) {
    const q = [...new Set(tokens(query))];
    const N = this.docs.length;
    return this.docs.filter(filter).map((d) => {
      let score = 0;
      for (const t of q) {
        const f = d.toks.filter((x) => x === t).length;
        if (!f) continue;
        const idf = Math.log(1 + (N - this.df.get(t) + 0.5) / (this.df.get(t) + 0.5));
        score += idf * (f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + this.b * d.toks.length / this.avg));
      }
      return { ...d, score };
    }).filter((d) => d.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
  }
}

/* ------------------------------------------------------------------ index build */
let state = null; // { schemaIndex, docIndex, columns, builtAt }

function loadDocs() {
  const candidates = [path.resolve(__dirname, '../../../../docs'), path.resolve(process.cwd(), '../docs'), path.resolve(process.cwd(), 'docs')];
  const dir = candidates.find((d) => fs.existsSync(d));
  if (!dir) return [];
  const chunks = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    if (/IMPLEMENTATION_PLAN|ARCHITECTURE/.test(f)) continue; // developer-only material
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    let heading = f; let buf = [];
    const flush = () => {
      const body = buf.join('\n').trim();
      if (body.length > 40) {
        // split long sections into ~1200 char windows
        for (let i = 0; i < body.length; i += 1100) chunks.push({ id: `${f}#${heading}#${i}`, source: f.replace('.md', ''), heading, text: `${heading}\n${body.slice(i, i + 1300)}` });
      }
      buf = [];
    };
    for (const line of text.split(/\r?\n/)) {
      if (/^#{1,4}\s/.test(line)) { flush(); heading = line.replace(/^#+\s*/, ''); } else buf.push(line);
    }
    flush();
  }
  return chunks;
}

async function build() {
  const cols = await internalQuery(
    `SELECT table_name, column_name, data_type FROM information_schema.columns
     WHERE table_schema = 'reporting' ORDER BY table_name, ordinal_position`);
  // materialized views are not in information_schema.columns
  const mv = await internalQuery(
    `SELECT c.relname AS table_name, a.attname AS column_name, format_type(a.atttypid, a.atttypmod) AS data_type
     FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'reporting' AND c.relkind = 'm' AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.relname, a.attnum`).catch(() => []);
  const columns = {};
  for (const r of [...cols, ...mv]) (columns[r.table_name] ||= []).push(`${r.column_name} ${r.data_type.replace('character varying', 'text').replace('timestamp without time zone', 'timestamp').replace('timestamp with time zone', 'timestamptz').replace('double precision', 'float').replace(/numeric\(.*\)/, 'numeric')}`);
  const schemaDocs = Object.entries(VIEWS).filter(([v]) => columns[v]).map(([v, meta]) => ({
    id: v, view: v, perms: meta.perms, desc: meta.desc, cols: columns[v],
    text: `${v.replace(/_/g, ' ')} ${meta.desc} ${columns[v].map((c) => c.split(' ')[0]).join(' ')}`,
  }));
  state = { schemaIndex: new BM25(schemaDocs), docIndex: new BM25(loadDocs()), columns, builtAt: Date.now() };
  logger.info({ views: schemaDocs.length, docChunks: state.docIndex.docs.length }, 'AI knowledge index built');
  return state;
}
async function ensure() {
  if (!state || Date.now() - state.builtAt > 30 * 60 * 1000) await build();
  return state;
}

/* ------------------------------------------------------------------ per-user access */
function allowedViews(user) {
  return new Set(Object.entries(VIEWS)
    .filter(([, m]) => m.perms === ANY || m.perms.some((p) => hasPermission(user, p)))
    .map(([v]) => v));
}

function describeView(d) {
  return `reporting.${d.view} — ${d.desc}\n  columns: ${d.cols.join(', ')}`;
}

/** Retrieve the context for a question. */
async function retrieve(question, user, { k = 4 } = {}) {
  const st = await ensure();
  const allowed = allowedViews(user);
  let views = st.schemaIndex.search(question, k, (d) => allowed.has(d.view));
  // always give the model something to work with
  if (views.length < 3) {
    const extra = st.schemaIndex.docs.filter((d) => allowed.has(d.view) && !views.some((v) => v.view === d.view) && ['po_line_status', 'fact_production', 'fact_dispatch', 'material_stock', 'dim_date'].includes(d.view));
    views = [...views, ...extra].slice(0, Math.max(k, 3));
  }
  const conceptual = /\b(how|why|what is|what are|meaning|mean|define|rule|policy|process|explain|allowed|can i|should)\b/i.test(question);
  const docs = conceptual ? st.docIndex.search(question, 2) : [];
  const entities = await groundEntities(question, allowed).catch(() => []);
  return { views, docs, entities, allowed };
}

/** Search the document corpus (exposed to the model as a tool). */
async function searchDocs(query, k = 4) {
  const st = await ensure();
  return st.docIndex.search(query, k).map((d) => ({ source: d.source, heading: d.heading, text: d.text.slice(0, 1300) }));
}

/** Describe more views on request (exposed to the model as a tool). */
async function viewDetails(names, user) {
  const st = await ensure();
  const allowed = allowedViews(user);
  return names.map((n) => String(n).replace(/^reporting\./, '').toLowerCase())
    .map((n) => (allowed.has(n) ? st.schemaIndex.docs.find((d) => d.view === n) : null))
    .filter(Boolean).map(describeView);
}

/* ------------------------------------------------------------------ entity grounding */
const ENTITY_SOURCES = [
  { type: 'customer', view: 'dim_customer', sql: 'SELECT name FROM reporting.dim_customer' },
  { type: 'item', view: 'dim_item', sql: 'SELECT name FROM reporting.dim_item' },
  { type: 'material', view: 'dim_material', sql: 'SELECT name FROM reporting.dim_material' },
  { type: 'vendor', view: 'dim_vendor', sql: 'SELECT name FROM reporting.dim_vendor' },
];
let entityCache = { at: 0, rows: [] };
async function groundEntities(question, allowed) {
  if (Date.now() - entityCache.at > 10 * 60 * 1000) {
    const rows = [];
    for (const s of ENTITY_SOURCES) {
      // eslint-disable-next-line no-await-in-loop
      const r = await internalQuery(`${s.sql} LIMIT 5000`).catch(() => []);
      for (const x of r) rows.push({ type: s.type, view: s.view, name: x.name, toks: tokens(x.name) });
    }
    entityCache = { at: Date.now(), rows };
  }
  const q = new Set(tokens(question));
  const ql = question.toLowerCase();
  return entityCache.rows
    .filter((e) => allowed.has(e.view))
    .map((e) => {
      const hit = e.toks.filter((t) => q.has(t) && t.length > 2).length;
      const exact = ql.includes(e.name.toLowerCase()) ? 3 : 0;
      return { ...e, score: exact + hit / Math.max(1, e.toks.length) };
    })
    .filter((e) => e.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ type, name }) => ({ type, name }));
}

module.exports = { retrieve, searchDocs, viewDetails, allowedViews, describeView, VIEWS, build };
