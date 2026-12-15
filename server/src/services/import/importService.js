'use strict';
/**
 * Excel import (docs/EXCEL_IMPORT.md).
 *   1. inspect  — upload, list worksheets, preview first rows, guess header row
 *   2. preview  — map columns → validate types/required, resolve references, detect duplicates,
 *                 compute derived values; NOTHING is written except the batch record + errors
 *   3. commit   — re-validate, then process every valid row inside one DB transaction using a
 *                 SAVEPOINT per row (a failing row is reported, others still commit)
 *   4. rollback — reverse everything a committed batch created (ledger reversals dated as the
 *                 original, masters deleted if unreferenced, updated masters restored)
 * Rows are never silently discarded: each one ends as SUCCESS, FAILED or SKIPPED with a reason.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const XLSX = require('xlsx');
const env = require('../../config/env');
const { prisma } = require('../../config/prisma');
const logger = require('../../config/logger');
const { audit } = require('../auditService');
const { TARGETS, COMMON_OPTIONS } = require('./targets');
const inventory = require('../inventoryService');
const poService = require('../poService');
const productionService = require('../productionService');
const { D, isDecimalLike, num } = require('../../utils/decimal');
const { nameKey, cleanName, unitCode, yesNo } = require('../../utils/normalize');
const { addDays } = require('../../utils/dates');
const { badRequest, notFound, conflict, forbidden } = require('../../utils/errors');
const { hasPermission } = require('../../middleware/auth');
const { buildExport } = require('../exportService');
const { normalizeHeatCode } = require('../../utils/heatCode');
const { nextDocNo } = require('../sequenceService');

const IMPORT_DIR = path.join(env.uploadDir, 'imports');
const MAX_ROWS = 50000;
const normHeader = (h) => String(h ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ───────────────────────────── file handling ─────────────────────────────

function storeUpload(file) {
  if (!file) throw badRequest('No file uploaded');
  const ext = path.extname(file.originalname).toLowerCase();
  if (!['.xlsx', '.xls', '.xlsm', '.csv'].includes(ext)) throw badRequest('Upload an Excel file (.xlsx, .xls) or CSV');
  fs.mkdirSync(IMPORT_DIR, { recursive: true });
  const token = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(path.join(IMPORT_DIR, `${token}${ext}`), file.buffer);
  fs.writeFileSync(path.join(IMPORT_DIR, `${token}.json`), JSON.stringify({ originalName: file.originalname, ext, size: file.size, at: new Date() }));
  return token;
}

function loadFile(token) {
  if (!/^[a-f0-9]{32}$/.test(token || '')) throw badRequest('Invalid upload token');
  const metaPath = path.join(IMPORT_DIR, `${token}.json`);
  if (!fs.existsSync(metaPath)) throw notFound('Uploaded file (it may have expired — upload again)');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const buf = fs.readFileSync(path.join(IMPORT_DIR, `${token}${meta.ext}`));
  // dense mode + row cap keeps memory bounded on sheets with huge formatted ranges
  const wb = XLSX.read(buf, { type: 'buffer', dense: true, cellDates: false, cellFormula: false, sheetRows: MAX_ROWS + 20 });
  return { wb, meta };
}

/** Extract a sheet as an array of rows of {v, t, w} cell objects (dense mode). */
function sheetRows(ws) {
  const data = ws['!data'] || [];
  const rows = [];
  for (let r = 0; r < data.length; r++) {
    const row = data[r] || [];
    rows.push(row.map((c) => (c ? { v: c.v, t: c.t, w: c.w } : null)));
  }
  // trim trailing empty rows
  while (rows.length && !rows[rows.length - 1].some((c) => c && c.v !== undefined && c.v !== null && String(c.v).trim() !== '')) rows.pop();
  return rows;
}

const cellText = (c) => (c === null || c === undefined ? '' : c.t === 'e' ? c.w || '#ERR' : c.w ?? (c.v === null || c.v === undefined ? '' : String(c.v)));
const isEmptyRow = (row) => !row || !row.some((c) => c && c.t !== 'z' && c.v !== undefined && c.v !== null && String(c.v).trim() !== '');

function guessHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const strings = (rows[i] || []).filter((c) => c && c.t === 's' && String(c.v).trim().length > 1);
    if (strings.length >= 3) return i + 1;
  }
  return 1;
}

async function inspect(ctx, file) {
  const token = storeUpload(file);
  const { wb, meta } = loadFile(token);
  const sheets = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows = sheetRows(ws);
    const headerRow = guessHeaderRow(rows);
    const hidden = wb.Workbook?.Sheets?.find((s) => s.name === name)?.Hidden ? true : false;
    return {
      name, hidden, rowCount: rows.length, headerRow,
      headers: (rows[headerRow - 1] || []).map(cellText),
      preview: rows.slice(0, Math.min(rows.length, headerRow + 8)).map((r) => (r || []).map(cellText)),
      suggestedTargets: Object.entries(TARGETS).filter(([, t]) => t.sheets.some((s) => s.toUpperCase() === name.toUpperCase())).map(([k]) => k),
      truncated: rows.length >= MAX_ROWS,
    };
  });
  return { token, fileName: meta.originalName, size: meta.size, sheets };
}

function targetsInfo(user) {
  return Object.entries(TARGETS).map(([key, t]) => ({
    key, label: t.label, sheets: t.sheets, allowed: hasPermission(user, t.permission),
    fields: t.fields.filter((f) => !f.sensitive || hasPermission(user, 'hr.salary.manage')),
    options: [...(t.options || []), ...COMMON_OPTIONS],
  }));
}

function suggestMapping(targetKey, headers) {
  const t = TARGETS[targetKey];
  const mapping = {};
  const used = new Set();
  for (const f of t.fields) {
    const aliases = f.aliases.map(normHeader);
    let idx = headers.findIndex((h, i) => !used.has(i) && aliases.includes(normHeader(h)));
    if (idx < 0) idx = headers.findIndex((h, i) => !used.has(i) && normHeader(h) && aliases.some((a) => normHeader(h).startsWith(a)));
    if (idx >= 0) { mapping[f.key] = idx; used.add(idx); }
  }
  return mapping;
}

// ───────────────────────────── value parsing ─────────────────────────────

function parseDate(c) {
  if (!c || c.v === null || c.v === undefined || c.v === '') return { value: null };
  if (c.t === 'n' && typeof c.v === 'number') {
    const p = XLSX.SSF.parse_date_code(c.v);
    if (!p || p.y < 1990 || p.y > 2100) return { error: `"${cellText(c)}" is not a valid date` };
    return { value: new Date(Date.UTC(p.y, p.m - 1, p.d)) };
  }
  if (c.t === 'd' && c.v instanceof Date) return { value: new Date(Date.UTC(c.v.getFullYear(), c.v.getMonth(), c.v.getDate())) };
  const s = String(c.v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return { value: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) };
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s); // Indian format DD-MM-YYYY
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const d = new Date(Date.UTC(y, +m[2] - 1, +m[1]));
    if (d.getUTCMonth() !== +m[2] - 1) return { error: `"${s}" is not a valid date` };
    return { value: d };
  }
  return { error: `"${s}" is not a valid date (use DD-MM-YYYY)` };
}

function parseValue(field, c) {
  if (c && c.t === 'e') return { error: `Excel error ${cellText(c)} in source cell`, value: null };
  const raw = c?.v;
  const empty = raw === null || raw === undefined || String(raw).trim() === '';
  if (empty) return field.required ? { error: `${field.label} is required` } : { value: null };
  switch (field.type) {
    case 'decimal': {
      const s = typeof raw === 'number' ? raw : String(raw).replace(/,/g, '').trim();
      if (!isDecimalLike(s) || !/^-?\d+(\.\d+)?$/.test(String(s))) return { error: `${field.label}: "${cellText(c)}" is not a number` };
      return { value: D(s) };
    }
    case 'int': {
      const nv = Number(raw);
      if (!Number.isInteger(nv)) return { error: `${field.label}: "${cellText(c)}" must be a whole number` };
      return { value: nv };
    }
    case 'date': return parseDate(c);
    case 'bool': {
      const b = yesNo(raw);
      if (b === null) return { error: `${field.label}: "${cellText(c)}" must be Yes or No` };
      return { value: b };
    }
    case 'unit': {
      const u = unitCode(raw);
      if (!u) return { error: `${field.label}: unknown unit "${cellText(c)}"` };
      return { value: u };
    }
    case 'moulding': {
      const k = nameKey(raw);
      if (!['HM', 'MM'].includes(k)) return { error: `${field.label}: "${cellText(c)}" must be HM or MM` };
      return { value: k };
    }
    default: return { value: cleanName(typeof raw === 'number' && c.w ? c.w : raw) };
  }
}

// ───────────────────────────── reference resolution ─────────────────────────────

async function buildLookups() {
  const [materials, vendors, customers, items, uoms, employees] = await Promise.all([
    prisma.material.findMany({ where: { deletedAt: null }, include: { uom: true } }),
    prisma.vendor.findMany({ where: { deletedAt: null } }),
    prisma.customer.findMany({ where: { deletedAt: null } }),
    prisma.item.findMany({ where: { deletedAt: null } }),
    prisma.unitOfMeasure.findMany(),
    prisma.employee.findMany({ where: { deletedAt: null }, select: { id: true, nameKey: true } }),
  ]);
  const byKey = (arr) => new Map(arr.map((x) => [x.nameKey, x]));
  // PO lines by "<PO number>|<item>" (and with customer) for linking production / dispatch history
  const lines = await prisma.customerPOLine.findMany({ select: { id: true, itemId: true, unitWeight: true, po: { select: { poNumber: true, customerId: true } } } });
  const itemKeyById = new Map(items.map((i) => [i.id, i.nameKey]));
  const poLines = new Map();
  for (const l of lines) {
    const base = `${nameKey(l.po.poNumber)}|${itemKeyById.get(l.itemId)}`;
    poLines.set(`${base}|${l.po.customerId}`, l);
    poLines.set(base, poLines.has(base) ? 'AMBIGUOUS' : l);
  }
  const defects = await prisma.defect.findMany({ where: { deletedAt: null } });
  const defectMap = new Map();
  for (const d of defects) { defectMap.set(nameKey(d.name), d); defectMap.set(nameKey(d.code), d); }
  return { materials: byKey(materials), vendors: byKey(vendors), customers: byKey(customers), items: byKey(items), uoms: new Map(uoms.map((u) => [u.code, u])), employees: new Map(employees.map((e) => [e.nameKey, e])), poLines, defects: defectMap };
}

// ───────────────────────────── validation ─────────────────────────────

/**
 * Validate every data row. Returns rows with { rowNumber, values, raw, status, messages, duplicateOf, calc }.
 * status: VALID | WARNING | ERROR | DUPLICATE | SKIP
 */
async function validateRows(targetKey, rows, headerRow, mapping, options, lookups) {
  const t = TARGETS[targetKey];
  const headers = (rows[headerRow - 1] || []).map(cellText);
  const headerKeys = new Set(headers.map(normHeader).filter(Boolean));
  const out = [];
  const seen = new Map();
  for (let i = headerRow; i < rows.length; i++) {
    const row = rows[i];
    const rowNumber = i + 1;
    if (isEmptyRow(row)) continue;
    const raw = {};
    headers.forEach((h, idx) => { if (h) raw[h] = cellText(row[idx]); });
    // Repeated header rows inside the data (po2 has a second header block) are skipped, not lost.
    const texts = (row || []).map((c) => normHeader(cellText(c))).filter(Boolean);
    if (texts.length >= 3 && texts.filter((x) => headerKeys.has(x)).length >= Math.min(3, texts.length)) {
      out.push({ rowNumber, raw, values: {}, status: 'SKIP', messages: ['Repeated header row'] });
      continue;
    }
    const values = {};
    const messages = [];
    let hasError = false;
    for (const f of t.fields) {
      const col = mapping[f.key];
      if (col === undefined || col === null || col === '') {
        if (f.required) { messages.push(`${f.label} is not mapped`); hasError = true; }
        continue;
      }
      const res = parseValue(f, row[Number(col)]);
      if (res.error) { messages.push(res.error); if (f.required || !res.value) hasError = !!f.required || hasError; if (!f.required) messages[messages.length - 1] += ' (ignored)'; }
      values[f.key] = res.value ?? null;
    }
    const rec = { rowNumber, raw, values, messages, status: hasError ? 'ERROR' : messages.length ? 'WARNING' : 'VALID', calc: {} };
    if (!hasError) await validateBusiness(targetKey, rec, options, lookups, seen);
    out.push(rec);
  }
  return out;
}

function needRef(rec, map, name, label, options, createKind) {
  if (!name) return null;
  const hit = map.get(nameKey(name));
  if (hit) return hit;
  if (options.createMissingMasters && createKind) {
    rec.messages.push(`${label} "${name}" will be created`);
    if (rec.status === 'VALID') rec.status = 'WARNING';
    return { pending: true, name };
  }
  rec.messages.push(`${label} "${name}" not found in master data`);
  rec.status = 'ERROR';
  return null;
}

function fixHeat(rec, options) {
  const v = rec.values;
  if (!v.heatNo) return;
  if (nameKey(v.heatNo) === 'STOCK') return;
  const r = normalizeHeatCode(v.heatNo, v.date);
  if (r.changed && options.fixHeatCodes) { rec.calc.originalHeatNo = String(v.heatNo); v.heatNo = r.heatNo; rec.messages.push(r.note); if (rec.status === 'VALID') rec.status = 'WARNING'; }
  else if (r.mismatch) { rec.messages.push(r.note); if (rec.status === 'VALID') rec.status = 'WARNING'; }
}

function findPoLine(L, poNumber, itemName, customerId) {
  if (!poNumber) return null;
  const base = `${nameKey(poNumber)}|${nameKey(itemName)}`;
  const withCust = customerId ? L.poLines.get(`${base}|${customerId}`) : null;
  if (withCust) return withCust;
  const l = L.poLines.get(base);
  return l && l !== 'AMBIGUOUS' ? l : null;
}

async function validateBusiness(targetKey, rec, options, L, seen) {
  const v = rec.values;
  const dupKey = (k) => {
    if (seen.has(k)) { rec.status = 'DUPLICATE'; rec.duplicateOf = seen.get(k); rec.messages.push(`Duplicate of row ${seen.get(k)} in this file`); return true; }
    seen.set(k, rec.rowNumber);
    return false;
  };
  switch (targetKey) {
    case 'materials':
    case 'vendors':
    case 'customers':
    case 'items':
    case 'employees': {
      const map = { materials: L.materials, vendors: L.vendors, customers: L.customers, items: L.items, employees: L.employees }[targetKey];
      const key = nameKey(v.name);
      if (dupKey(key)) return;
      const existing = map.get(key);
      if (existing) { rec.existingId = existing.id; rec.status = 'DUPLICATE'; rec.messages.push('Already exists in the ERP — will be skipped unless you choose to update existing records'); }
      if (targetKey === 'items') {
        if (v.customer) needRef(rec, L.customers, v.customer, 'Customer', options, 'customer');
        if (v.unitWeight && D(v.unitWeight).lte(0)) { rec.status = 'ERROR'; rec.messages.push('Unit weight must be greater than 0'); }
        rec.calc.boxWeight = v.unitWeight ? num(D(v.unitWeight).times(v.qtyPerBox || 1)) : null;
        if (v.coreType && v.coreRequired === false) rec.messages.push('Core type given but CORE = No');
      }
      if (targetKey === 'materials' && !v.uom) { rec.status = 'ERROR'; rec.messages.push('Unit is required'); }
      return;
    }
    case 'rm-inward': {
      const remarks = nameKey(v.remarks);
      rec.calc.kind = remarks === 'STOCK' && options.remarksStockAsOpening ? 'OPENING' : remarks === 'ADJ' && options.remarksAdjAsAdjustment ? 'ADJUSTMENT' : 'INWARD';
      const m = needRef(rec, L.materials, v.material, 'Material', options, 'material');
      if (v.vendor) needRef(rec, L.vendors, v.vendor, 'Vendor', options, 'vendor');
      if (v.qty && D(v.qty).lte(0) && rec.calc.kind !== 'ADJUSTMENT') { rec.status = 'ERROR'; rec.messages.push('Quantity must be greater than 0'); }
      if (m && !m.pending && v.units && m.uom.code !== v.units) { rec.messages.push(`Unit ${v.units} differs from material unit ${m.uom.code}`); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      if (v.price && v.qty && D(v.qty).gt(0)) {
        rec.calc.unitRate = num(options.priceMode === 'RATE' ? D(v.price) : D(v.price).div(v.qty), 4);
        rec.calc.amount = num(options.priceMode === 'RATE' ? D(v.price).times(v.qty) : D(v.price), 2);
      }
      if (rec.calc.kind === 'INWARD' && !v.price) { rec.messages.push('No price — stock is updated but no price history point is created'); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      if (dupKey(`${nameKey(v.material)}|${v.date?.toISOString()}|${nameKey(v.billNo)}|${v.qty}`)) return;
      if (m && !m.pending && rec.calc.kind === 'INWARD') {
        const exists = await prisma.materialInward.findFirst({ where: { materialId: m.id, inwardDate: v.date, qty: v.qty, billNo: v.billNo || null, status: 'ACTIVE' } });
        if (exists) { rec.status = 'DUPLICATE'; rec.messages.push(`Same inward already recorded (${exists.inwardNo})`); }
      }
      if (m && !m.pending && rec.calc.kind === 'OPENING') {
        // an opening entry for the same material/date/qty that has not been reversed
        const exists = await prisma.inventoryTransaction.findFirst({ where: { materialId: m.id, type: 'OPENING', txnDate: v.date, qty: v.qty, reversedBy: null } });
        if (exists) { rec.status = 'DUPLICATE'; rec.messages.push('Same opening balance already recorded'); }
      }
      if (m && !m.pending && rec.calc.kind === 'ADJUSTMENT') {
        const exists = await prisma.stockAdjustment.findFirst({ where: { materialId: m.id, adjustmentDate: v.date, qty: v.qty, status: 'APPROVED' } });
        if (exists) { rec.status = 'DUPLICATE'; rec.messages.push('Same stock adjustment already recorded'); }
      }
      return;
    }
    case 'rm-used': {
      if (options.skipZeroQty && v.qty && D(v.qty).isZero()) { rec.status = 'SKIP'; rec.messages.push('Quantity is 0'); return; }
      fixHeat(rec, options);
      const m = needRef(rec, L.materials, v.material, 'Material', options, 'material');
      if (v.qty && D(v.qty).lt(0)) { rec.status = 'ERROR'; rec.messages.push('Quantity cannot be negative'); }
      if (m && !m.pending && v.units && m.uom.code !== v.units) { rec.messages.push(`Unit ${v.units} differs from material unit ${m.uom.code}`); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      if (!v.heatNo) { rec.messages.push('No heat number'); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      if (dupKey(`${nameKey(v.material)}|${v.date?.toISOString()}|${nameKey(v.heatNo)}|${v.qty}`)) return;
      if (m && !m.pending) {
        const heat = v.heatNo ? await prisma.heat.findUnique({ where: { heatNo: String(v.heatNo) } }) : null;
        const exists = await prisma.materialConsumption.findFirst({ where: { materialId: m.id, consumptionDate: v.date, qty: v.qty, heatId: heat?.id ?? null, status: 'ACTIVE' } });
        if (exists) { rec.status = 'DUPLICATE'; rec.messages.push('Same consumption already recorded'); }
      }
      return;
    }
    case 'opening-stock': {
      if (!options.openingDate) { rec.status = 'ERROR'; rec.messages.push('Choose the opening stock date in the options'); return; }
      const m = needRef(rec, L.materials, v.material, 'Material', options, 'material');
      if (dupKey(nameKey(v.material))) return;
      if (m && !m.pending) {
        const exists = await prisma.inventoryTransaction.findFirst({ where: { materialId: m.id, type: 'OPENING', txnDate: new Date(options.openingDate), reversedBy: null } });
        if (exists) { rec.status = 'DUPLICATE'; rec.messages.push('Opening balance already recorded for this date'); }
        if (options.updateMinStock && v.minStock !== null && m.minStock !== null && !D(m.minStock).eq(v.minStock)) rec.messages.push(`Minimum stock will change ${num(m.minStock)} → ${num(v.minStock)}`);
      }
      return;
    }
    case 'customer-pos': {
      const item = needRef(rec, L.items, v.item, 'Item', options, null);
      let customer = null;
      if (v.customer) customer = needRef(rec, L.customers, v.customer, 'Customer', options, 'customer');
      else if (item?.customerId) customer = [...L.customers.values()].find((c) => c.id === item.customerId);
      if (!customer) { rec.status = 'ERROR'; rec.messages.push('Customer cannot be determined (not in row and item has no customer)'); return; }
      rec.calc.customerKey = customer.pending ? nameKey(customer.name) : customer.nameKey;
      rec.calc.customerName = customer.name;
      if (!v.poNumber && options.skipNoPoNumber) { rec.status = 'SKIP'; rec.messages.push('No PO number — skipped by choice (enter manually later)'); return; }
      if (!v.poNumber) { rec.messages.push('No PO number — a reference-pending PO will be created'); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      if (v.orderQty && D(v.orderQty).lte(0)) { rec.status = 'ERROR'; rec.messages.push('Order quantity must be greater than 0'); }
      if (item && v.orderQty) rec.calc.totalWeight = num(D(v.orderQty).times(item.unitWeight));
      rec.calc.committedDate = v.committedDate || (v.poDate ? addDays(v.poDate, 15) : null);
      if (v.poNumber && dupKey(`${rec.calc.customerKey}|${nameKey(v.poNumber)}|${nameKey(v.item)}`)) return;
      if (v.poNumber && item && !customer.pending) {
        const exists = await prisma.customerPOLine.findFirst({ where: { itemId: item.id, po: { customerId: customer.id, poNumber: cleanName(v.poNumber) } } });
        if (exists) { rec.status = 'DUPLICATE'; rec.messages.push('This PO line already exists'); }
      }
      return;
    }
    case 'production-plan': {
      if (!/^\d{4}-\d{2}$/.test(options.month || '')) { rec.status = 'ERROR'; rec.messages.push('Choose the plan month in the options'); return; }
      const item = needRef(rec, L.items, v.item, 'Item', options, null);
      if (item && v.unitWeight && !D(item.unitWeight).eq(v.unitWeight)) rec.messages.push(`Unit weight ${num(v.unitWeight)} differs from item master ${num(item.unitWeight)}`);
      if (item) rec.calc.totalWeight = num(D(v.qty || 0).times(v.unitWeight || item.unitWeight));
      return;
    }
    case 'production-history': {
      const item = needRef(rec, L.items, v.item, 'Item', options, null);
      if (!item) return;
      fixHeat(rec, options);
      const castings = v.castings ?? (v.boxesPoured !== null ? D(v.boxesPoured).times(v.boxQty || item.qtyPerBox || 1) : null);
      if (!castings || D(castings).lte(0)) { rec.status = 'SKIP'; rec.messages.push('No castings poured'); return; }
      rec.calc.castings = num(castings);
      rec.calc.inHouseRej = num(v.inHouseRej || 0);
      if (D(rec.calc.inHouseRej).gt(castings)) { rec.messages.push(`In-house rejection ${rec.calc.inHouseRej} exceeds castings poured ${num(castings)} — the excess is recorded as a separate rejection (as in the workbook)`); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      rec.calc.good = num(D(castings).gt(rec.calc.inHouseRej) ? D(castings).minus(rec.calc.inHouseRej) : D(0));
      const customer = v.customer ? L.customers.get(nameKey(v.customer)) : null;
      if (v.poNumber) {
        const line = findPoLine(L, v.poNumber, v.item, customer?.id || item.customerId);
        if (line) rec.calc.poLineId = line.id;
        else { rec.messages.push(`PO ${v.poNumber} / ${v.item} not found — stored without PO link`); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      }
      if (v.unitWeight && !D(item.unitWeight).eq(v.unitWeight)) rec.messages.push(`Unit weight ${num(v.unitWeight)} (sheet) differs from item master ${num(item.unitWeight)} — sheet value kept`);
      return;
    }
    case 'dispatch-history': {
      const item = needRef(rec, L.items, v.item, 'Item', options, null);
      const customer = needRef(rec, L.customers, v.customer, 'Customer', options, 'customer');
      if (!item || !customer) return;
      if (!v.qty || D(v.qty).lte(0)) { rec.status = 'SKIP'; rec.messages.push('Quantity is 0'); return; }
      if (v.poNumber) {
        const line = findPoLine(L, v.poNumber, v.item, customer.id);
        if (line) rec.calc.poLineId = line.id;
        else { rec.messages.push(`PO ${v.poNumber} / ${v.item} not found — stored without PO link`); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      } else { rec.messages.push('No PO number — stored as dispatch without PO'); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      return;
    }
    case 'rejection-details': {
      const item = needRef(rec, L.items, v.item, 'Item', options, null);
      if (!item) return;
      // REJECTION dates are inspection dates (often days after pouring), so the heat code is not
      // checked against them. Matching tries the heat as typed and its month-corrected form.
      if (v.heatNo) {
        const alt = normalizeHeatCode(v.heatNo, v.date);
        rec.calc.heatCandidates = [...new Set([String(v.heatNo).trim(), alt.heatNo])];
      }
      if (!v.qty || D(v.qty).lte(0)) { rec.status = 'SKIP'; rec.messages.push('Rejected quantity is 0'); return; }
      const t = nameKey(v.type);
      rec.calc.stage = t.startsWith('VENDOR') ? 'VENDOR' : t.startsWith('CUSTOMER') ? 'CUSTOMER_END' : 'FINAL';
      if (!v.defect) { rec.messages.push('No defect named — recorded as "Unspecified"'); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      else if (!L.defects.get(nameKey(v.defect))) { rec.messages.push(`Defect "${v.defect}" will be added to the defect master`); if (rec.status === 'VALID') rec.status = 'WARNING'; }
      return;
    }
    default:
  }
}

// ───────────────────────────── preview ─────────────────────────────

function summarize(rows) {
  const s = { total: rows.length, VALID: 0, WARNING: 0, ERROR: 0, DUPLICATE: 0, SKIP: 0 };
  for (const r of rows) s[r.status] = (s[r.status] || 0) + 1;
  return s;
}

async function preview(ctx, { token, sheetName, target, headerRow, mapping, options = {} }) {
  const t = TARGETS[target];
  if (!t) throw badRequest('Unknown import target');
  if (!hasPermission(ctx.user, t.permission)) throw forbidden(`Importing ${t.label} requires ${t.permission}`);
  const { wb, meta } = loadFile(token);
  const ws = wb.Sheets[sheetName];
  if (!ws) throw badRequest(`Worksheet "${sheetName}" not found`);
  const rows = sheetRows(ws);
  const hr = Number(headerRow) || guessHeaderRow(rows);
  const headers = (rows[hr - 1] || []).map(cellText);
  const map = mapping && Object.keys(mapping).length ? mapping : suggestMapping(target, headers);
  const opts = defaultOptions(target, options);
  const lookups = await buildLookups();
  const validated = await validateRows(target, rows, hr, map, opts, lookups);
  const summary = summarize(validated);
  const mappedCols = new Set(Object.values(map).map(Number));
  const unmappedHeaders = headers.map((h, i) => ({ h, i })).filter((x) => x.h && !mappedCols.has(x.i)).map((x) => x.h);
  const missingRequired = t.fields.filter((f) => f.required && (map[f.key] === undefined || map[f.key] === null || map[f.key] === '')).map((f) => f.label);

  const batch = await prisma.importBatch.create({
    data: {
      fileName: meta.originalName, sheetName, target, status: 'PREVIEWED', totalRows: summary.total, mapping: map,
      options: { ...opts, token, headerRow: hr }, summary, createdById: ctx.user.id,
      errors: {
        create: validated.filter((r) => r.status !== 'VALID').slice(0, 5000).map((r) => ({
          rowNumber: r.rowNumber, severity: r.status === 'ERROR' ? 'ERROR' : r.status === 'WARNING' ? 'WARNING' : 'SKIPPED', message: r.messages.join('; ') || r.status, rawData: r.raw,
        })),
      },
    },
  });
  return {
    batchId: batch.id, target, sheetName, headerRow: hr, headers, mapping: map, options: opts, summary, unmappedHeaders, missingRequired,
    fields: t.fields, rows: validated.slice(0, 500).map((r) => ({ rowNumber: r.rowNumber, status: r.status, messages: r.messages, values: toDisplay(r.values), calc: toDisplay(r.calc) })),
  };
}

const toDisplay = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, v && typeof v === 'object' && typeof v.toFixed === 'function' && !(v instanceof Date) ? Number(v) : v]));

function defaultOptions(target, options) {
  const defs = [...(TARGETS[target].options || []), ...COMMON_OPTIONS];
  const o = {};
  for (const d of defs) o[d.key] = options[d.key] !== undefined && options[d.key] !== '' ? options[d.key] : d.default;
  for (const d of defs) if (d.type === 'bool') o[d.key] = o[d.key] === true || o[d.key] === 'true';
  return o;
}

// ───────────────────────────── commit ─────────────────────────────

async function ensureMaster(tx, kind, name, L, batchId, records) {
  const key = nameKey(name);
  const map = { material: L.materials, vendor: L.vendors, customer: L.customers }[kind];
  if (map.get(key) && !map.get(key).pending) return map.get(key);
  const prefix = { material: 'MAT', vendor: 'VEN', customer: 'CUS' }[kind];
  const seq = await tx.$queryRaw`INSERT INTO document_sequences (key, value) VALUES (${'CODE-' + prefix}, 1) ON CONFLICT (key) DO UPDATE SET value = document_sequences.value + 1 RETURNING value`;
  const code = `${prefix}-${String(seq[0].value).padStart(4, '0')}`;
  let row;
  if (kind === 'material') {
    const uom = L.uoms.get('KG') || [...L.uoms.values()][0];
    row = await tx.material.create({ data: { code, name: cleanName(name), nameKey: key, uomId: uom.id, importBatchId: batchId, remarks: 'Created by import — complete the details' }, include: { uom: true } });
  } else {
    row = await tx[kind].create({ data: { code, name: cleanName(name), nameKey: key, importBatchId: batchId } });
  }
  records.push({ batchId, entity: kind, entityId: String(row.id), action: 'CREATED' });
  map.set(key, row);
  return row;
}

async function processRow(tx, ctx, target, rec, opts, L, batchId, records, poGroups) {
  const v = rec.values;
  const update = rec.status === 'DUPLICATE' && rec.existingId && opts.duplicatePolicy === 'update';
  const track = (entity, id, action = 'CREATED', before = null) => records.push({ batchId, entity, entityId: String(id), action, before });
  switch (target) {
    case 'materials': {
      const uom = L.uoms.get(v.uom);
      if (!uom) throw new Error(`Unit ${v.uom} is not configured`);
      const data = { name: cleanName(v.name), nameKey: nameKey(v.name), uomId: uom.id, minStock: v.minStock, urgency: v.urgency, reorderTarget: v.reorderTarget, ...(v.category ? { category: v.category } : {}) };
      if (update) {
        const before = await tx.material.findUnique({ where: { id: rec.existingId } });
        await tx.material.update({ where: { id: rec.existingId }, data });
        track('material', rec.existingId, 'UPDATED', before);
      } else {
        const m = await ensureMasterCode(tx, 'MAT');
        const row = await tx.material.create({ data: { ...data, code: m, importBatchId: batchId } });
        track('material', row.id);
      }
      return;
    }
    case 'vendors':
    case 'customers': {
      const model = target === 'vendors' ? 'vendor' : 'customer';
      const data = { name: cleanName(v.name), nameKey: nameKey(v.name), gstin: v.gstin || undefined, city: v.city || undefined, ...(model === 'vendor' && v.phone ? { phone: v.phone } : {}) };
      if (update) {
        const before = await tx[model].findUnique({ where: { id: rec.existingId } });
        await tx[model].update({ where: { id: rec.existingId }, data });
        track(model, rec.existingId, 'UPDATED', before);
      } else {
        const row = await tx[model].create({ data: { ...data, code: await ensureMasterCode(tx, model === 'vendor' ? 'VEN' : 'CUS'), importBatchId: batchId } });
        track(model, row.id);
      }
      return;
    }
    case 'items': {
      const customer = v.customer ? await ensureMaster(tx, 'customer', v.customer, L, batchId, records) : null;
      const uom = L.uoms.get(v.uom || 'KG') || L.uoms.get('KG');
      const data = {
        name: cleanName(v.name), nameKey: nameKey(v.name), customerId: customer?.id ?? null, unitWeight: v.unitWeight, qtyPerBox: v.qtyPerBox || 1,
        rrWeight: v.rrWeight, uomId: uom.id, moldType: v.moldType, coreRequired: v.coreRequired ?? !!v.coreType, coreType: v.coreType,
        mouldingType: v.mouldingType || (/\sMM$/i.test(String(v.name)) ? 'MM' : 'HM'), machining: v.machining ?? false,
      };
      let itemId;
      if (update) {
        const before = await tx.item.findUnique({ where: { id: rec.existingId } });
        await tx.item.update({ where: { id: rec.existingId }, data });
        track('item', rec.existingId, 'UPDATED', before);
        itemId = rec.existingId;
      } else {
        const row = await tx.item.create({ data: { ...data, code: await ensureMasterCode(tx, 'ITM'), importBatchId: batchId } });
        track('item', row.id);
        itemId = row.id;
        L.items.set(row.nameKey, row);
      }
      if (v.coreWeight && D(v.coreWeight).gt(0)) {
        const cw = await tx.itemCoreWeight.create({ data: { itemId, coreName: 'Core', coreType: v.coreType || null, coreWeight: v.coreWeight, coresPerCasting: 1, remarks: 'Imported from CORE WEIGHT column' } });
        track('itemCoreWeight', cw.id);
      }
      return;
    }
    case 'employees': {
      const data = {
        name: cleanName(v.name), nameKey: nameKey(v.name), designation: v.designation, reportType: v.reportType, salaryType: v.salaryType,
        status: ['ACTIVE', 'RESIGNED', 'TERMINATED', 'ON_LEAVE'].includes(nameKey(v.status)) ? nameKey(v.status) : 'ACTIVE',
        pfApplicable: v.pf ?? false, esiApplicable: v.esi ?? false,
      };
      let empId;
      if (update) {
        const before = await tx.employee.findUnique({ where: { id: rec.existingId } });
        await tx.employee.update({ where: { id: rec.existingId }, data });
        track('employee', rec.existingId, 'UPDATED', before);
        empId = rec.existingId;
      } else {
        const row = await tx.employee.create({ data: { ...data, employeeCode: await ensureMasterCode(tx, 'EMP'), importBatchId: batchId } });
        track('employee', row.id);
        empId = row.id;
      }
      if (v.salaryRate !== null && v.salaryRate !== undefined && hasPermission(ctx.user, 'hr.salary.manage')) {
        const rt = nameKey(v.reportType);
        const rateUnit = rt.startsWith('CONTRACT') ? (opts.contractRateUnit || 'PER_KG') : nameKey(v.salaryType) === 'MONTHLY' && D(v.salaryRate).gt(2000) ? 'PER_MONTH' : 'PER_DAY';
        const s = await tx.salaryStructure.create({ data: { employeeId: empId, effectiveFrom: new Date(Date.UTC(new Date().getUTCFullYear(), 3, 1)), salaryRate: v.salaryRate, rateUnit, workingHours: v.workingHours, otType: v.otType, otRate: v.otRate, transportAllowance: v.transportAllowance, remarks: 'Imported from EMPLOYEE MASTER' } });
        track('salaryStructure', s.id);
      }
      return;
    }
    case 'rm-inward': {
      const m = await ensureMaster(tx, 'material', v.material, L, batchId, records);
      const vendor = v.vendor ? await ensureMaster(tx, 'vendor', v.vendor, L, batchId, records) : null;
      if (rec.calc.kind === 'OPENING') {
        const t = await inventory.recordOpening(ctx, { materialId: m.id, date: v.date, qty: v.qty, remarks: `Imported opening (${v.remarks})` }, { tx, importBatchId: batchId });
        track('inventoryTransaction', t.id);
        return;
      }
      if (rec.calc.kind === 'ADJUSTMENT') {
        const a = await tx.stockAdjustment.create({ data: { materialId: m.id, adjustmentDate: v.date, qty: v.qty, reason: `Imported adjustment: ${v.remarks}`, status: 'APPROVED', createdById: ctx.user.id, approvedById: ctx.user.id, approvedAt: new Date(), sourceType: 'IMPORT', sourceId: batchId } });
        const loc = await inventory.defaultLocationId(tx);
        const t = await tx.inventoryTransaction.create({ data: { materialId: m.id, locationId: loc, txnDate: v.date, type: 'ADJUSTMENT', qty: v.qty, refType: 'StockAdjustment', refId: a.id, remarks: a.reason, importBatchId: batchId, createdById: ctx.user.id } });
        track('stockAdjustment', a.id);
        track('inventoryTransaction', t.id);
        return;
      }
      const price = v.price ? (opts.priceMode === 'RATE' ? { unitRate: v.price } : { amount: v.price }) : {};
      const inward = await inventory.recordInward(ctx, { inwardDate: v.date, billNo: v.billNo, vendorId: vendor?.id, materialId: m.id, qty: v.qty, ...price, remarks: v.remarks, qcStatus: 'ACCEPTED' }, { tx, importBatchId: batchId });
      track('materialInward', inward.id);
      return;
    }
    case 'rm-used': {
      const m = await ensureMaster(tx, 'material', v.material, L, batchId, records);
      const c = await inventory.recordConsumption(ctx, { consumptionDate: v.date, materialId: m.id, qty: v.qty, heatNo: v.heatNo }, { tx, importBatchId: batchId });
      track('materialConsumption', c.id);
      return;
    }
    case 'opening-stock': {
      const m = await ensureMaster(tx, 'material', v.material, L, batchId, records);
      const t = await inventory.recordOpening(ctx, { materialId: m.id, date: new Date(opts.openingDate), qty: v.qty, remarks: 'Imported opening physical stock' }, { tx, importBatchId: batchId });
      track('inventoryTransaction', t.id);
      if (opts.updateMinStock && v.minStock !== null) {
        const before = await tx.material.findUnique({ where: { id: m.id } });
        await tx.material.update({ where: { id: m.id }, data: { minStock: v.minStock } });
        track('material', m.id, 'UPDATED', before);
      }
      return;
    }
    case 'customer-pos': {
      // grouped later — collect lines per (customer, PO number)
      const customer = v.customer ? await ensureMaster(tx, 'customer', v.customer, L, batchId, records) : [...L.customers.values()].find((c) => c.nameKey === rec.calc.customerKey);
      const item = L.items.get(nameKey(v.item));
      const poNumber = v.poNumber ? cleanName(v.poNumber) : null;
      const key = poNumber ? `${customer.id}|${nameKey(poNumber)}` : `${customer.id}|UNREF|${v.poDate.toISOString()}`;
      if (!poGroups.has(key)) poGroups.set(key, { customerId: customer.id, poNumber, poDate: v.poDate, lines: [], rows: [], closed: true });
      const g = poGroups.get(key);
      g.lines.push({ itemId: item.id, orderQty: v.orderQty, poPrice: v.poPrice, committedDate: v.committedDate || undefined });
      g.rows.push(rec.rowNumber);
      if (v.poDate < g.poDate) g.poDate = v.poDate;
      if (nameKey(v.status) !== 'CLOSED') g.closed = false;
      return;
    }
    case 'production-plan': {
      const item = L.items.get(nameKey(v.item));
      poGroups.planLines = poGroups.planLines || [];
      poGroups.planLines.push({ itemId: item.id, plannedQty: v.qty, unitWeight: v.unitWeight || item.unitWeight, priority: ['HIGH', 'MEDIUM', 'LOW'].includes(nameKey(v.priority)) ? nameKey(v.priority) : 'MEDIUM', mouldingType: v.mouldingType || item.mouldingType });
      return;
    }
    case 'production-history': {
      const item = L.items.get(nameKey(v.item));
      const isStock = v.heatNo && nameKey(v.heatNo) === 'STOCK';
      const heatId = v.heatNo && !isStock ? await inventory.findOrCreateHeat(tx, { heatNo: v.heatNo, date: v.date }) : null;
      const qty = D(rec.calc.castings);
      const uw = D(v.unitWeight || item.unitWeight);
      const notes = [];
      if (isStock) notes.push('Opening stock (heat recorded as "stock" in workbook)');
      if (rec.calc.originalHeatNo) notes.push(`Heat typed as ${rec.calc.originalHeatNo} in workbook`);
      if (v.customerRej && D(v.customerRej).gt(0)) notes.push(`Customer-end rejection ${num(v.customerRej)}`);
      if (v.vendorRej && D(v.vendorRej).gt(0)) notes.push(`Vendor rejection ${num(v.vendorRej)}`);
      if (v.poNumber && !rec.calc.poLineId) notes.push(`PO ${v.poNumber} not in order book`);
      const boxes = v.boxesPoured !== null && Number.isInteger(Number(v.boxesPoured)) ? Number(v.boxesPoured) : null;
      const e = await tx.productionEntry.create({
        data: {
          entryNo: await nextDocNo(tx, 'PRD', v.date), entryDate: v.date, heatId, itemId: item.id, poLineId: rec.calc.poLineId || null, poRef: !rec.calc.poLineId && v.poNumber ? String(v.poNumber).trim().slice(0, 60) : null,
          qty, unitWeight: uw, weight: qty.times(uw).toDecimalPlaces(3), mouldingType: v.mouldingType || item.mouldingType, boxes,
          status: 'APPROVED', approvedById: ctx.user.id, approvedAt: new Date(), remarks: notes.join('; ') || null, importBatchId: batchId, createdById: ctx.user.id,
        },
      });
      track('productionEntry', e.id);
      await poService.postFg(tx, { itemId: item.id, txnDate: v.date, type: 'PRODUCTION', qty, refType: 'ProductionEntry', refId: e.id, userId: ctx.user.id });
      const rejAll = D(rec.calc.inHouseRej);
      const rej = rejAll.gt(qty) ? qty : rejAll;
      const excess = rejAll.minus(rej);
      const qi = await tx.qualityInspection.create({
        data: {
          inspectionNo: await nextDocNo(tx, 'QCI', v.date), inspectionDate: v.date, productionEntryId: e.id, itemId: item.id, heatId, stage: 'FINAL',
          inspectedQty: qty, acceptedQty: qty.minus(rej), rejectedQty: rej, unitWeight: uw, rejectedWeight: rej.times(uw).toDecimalPlaces(3),
          remarks: 'Imported from PRODUCTION register', createdById: ctx.user.id,
        },
      });
      track('qualityInspection', qi.id);
      if (rej.gt(0)) await poService.postFg(tx, { itemId: item.id, txnDate: v.date, type: 'REJECTION', qty: rej.negated(), refType: 'QualityInspection', refId: qi.id, userId: ctx.user.id });
      if (excess.gt(0)) {
        // rejection larger than this pour (castings from earlier pours rejected now) — keep the workbook total
        const qx = await tx.qualityInspection.create({
          data: {
            inspectionNo: await nextDocNo(tx, 'QCI', v.date), inspectionDate: v.date, productionEntryId: e.id, itemId: item.id, heatId, stage: 'FINAL',
            inspectedQty: 0, acceptedQty: 0, rejectedQty: excess, unitWeight: uw, rejectedWeight: excess.times(uw).toDecimalPlaces(3),
            remarks: `Rejection exceeding castings of ${e.entryNo} (workbook row ${rec.rowNumber})`, createdById: ctx.user.id,
          },
        });
        track('qualityInspection', qx.id);
        await poService.postFg(tx, { itemId: item.id, txnDate: v.date, type: 'REJECTION', qty: excess.negated(), refType: 'QualityInspection', refId: qx.id, userId: ctx.user.id });
      }
      return;
    }
    case 'dispatch-history': {
      const item = L.items.get(nameKey(v.item));
      const customer = await ensureMaster(tx, 'customer', v.customer, L, batchId, records);
      const key = `${v.date.toISOString()}|${customer.id}|${nameKey(v.billNo) || `ROW${rec.rowNumber}`}`;
      poGroups.dispatches = poGroups.dispatches || new Map();
      if (!poGroups.dispatches.has(key)) poGroups.dispatches.set(key, { date: v.date, customerId: customer.id, billNo: v.billNo ? String(v.billNo).trim() : null, lines: [], rows: [] });
      const g = poGroups.dispatches.get(key);
      const uw = D(v.unitWeight || item.unitWeight);
      g.lines.push({ poLineId: rec.calc.poLineId || null, itemId: item.id, qty: D(v.qty), unitWeight: uw, weight: D(v.qty).times(uw).toDecimalPlaces(3), lineValue: v.value ?? null, remarks: v.poNumber && !rec.calc.poLineId ? `PO ${v.poNumber} not in order book` : null });
      g.rows.push(rec.rowNumber);
      return;
    }
    case 'rejection-details': {
      const item = L.items.get(nameKey(v.item));
      const defectName = v.defect ? cleanName(v.defect) : 'Unspecified';
      let defect = L.defects.get(nameKey(defectName));
      if (!defect) {
        defect = await tx.defect.create({ data: { code: await ensureMasterCode(tx, 'DEF'), name: defectName, category: 'Imported' } });
        L.defects.set(nameKey(defectName), defect);
        track('defect', defect.id);
      }
      const uw = D(v.unitWeight || item.unitWeight);
      const qty = D(v.qty);
      const reason = [v.moulder && `Moulder: ${v.moulder}`, v.grade && `Grade: ${v.grade}`, v.remarks].filter(Boolean).join('; ') || null;
      let inspectionId = null;
      if (rec.calc.stage === 'FINAL') {
        const near = { gte: addDays(v.date, -3), lte: addDays(v.date, 3) };
        const where = { itemId: item.id, stage: 'FINAL', recordStatus: 'ACTIVE', productionEntryId: { not: null } };
        let hit = null;
        if (rec.calc.heatCandidates) {
          const cands = await tx.qualityInspection.findMany({ where: { ...where, heat: { heatNo: { in: rec.calc.heatCandidates } } }, select: { id: true, inspectionDate: true } });
          const t = v.date.getTime();
          // nearest pour on or before the rejection date; otherwise the nearest after it
          cands.sort((x, y) => { const dx = t - x.inspectionDate.getTime(); const dy = t - y.inspectionDate.getTime(); return (dx < 0) - (dy < 0) || Math.abs(dx) - Math.abs(dy); });
          hit = cands[0] || null;
        }
        hit = hit
          || await tx.qualityInspection.findFirst({ where: { ...where, inspectionDate: v.date, rejectedQty: { gt: 0 } } })
          || await tx.qualityInspection.findFirst({ where: { ...where, inspectionDate: near, rejectedQty: { gt: 0 } }, orderBy: { inspectionDate: 'asc' } });
        if (hit) inspectionId = hit.id;
      }
      if (!inspectionId) {
        const heatRow = rec.calc.heatCandidates ? await tx.heat.findFirst({ where: { heatNo: { in: rec.calc.heatCandidates } } }) : null;
        const heatId = heatRow?.id ?? null;
        const stage = rec.calc.stage === 'FINAL' ? 'IN_HOUSE_UNLINKED' : rec.calc.stage;
        const qi = await tx.qualityInspection.create({
          data: {
            inspectionNo: await nextDocNo(tx, 'QCI', v.date), inspectionDate: v.date, itemId: item.id, heatId, stage,
            inspectedQty: 0, acceptedQty: 0, rejectedQty: qty, unitWeight: uw, rejectedWeight: qty.times(uw).toDecimalPlaces(3),
            remarks: stage === 'IN_HOUSE_UNLINKED' ? 'In-house rejection from REJECTION register with no matching production entry' : `${stage === 'VENDOR' ? 'Vendor' : 'Customer-end'} rejection from REJECTION register`,
            createdById: ctx.user.id,
          },
        });
        track('qualityInspection', qi.id);
        inspectionId = qi.id;
      }
      const rr = await tx.rejectionRecord.create({ data: { inspectionId, defectId: defect.id, qty, weight: qty.times(uw).toDecimalPlaces(3), reason, rootCause: v.rootCause || null, correctiveAction: v.prevention || null } });
      track('rejectionRecord', rr.id);
      return;
    }
    default:
      throw new Error('Unsupported target');
  }
}

async function ensureMasterCode(tx, prefix) {
  const seq = await tx.$queryRaw`INSERT INTO document_sequences (key, value) VALUES (${'CODE-' + prefix}, 1) ON CONFLICT (key) DO UPDATE SET value = document_sequences.value + 1 RETURNING value`;
  return `${prefix}-${String(seq[0].value).padStart(4, '0')}`;
}

async function commit(ctx, batchId, { duplicatePolicy = 'skip', confirmOverwrite = false } = {}) {
  const batch = await prisma.importBatch.findUnique({ where: { id: Number(batchId) } });
  if (!batch) throw notFound('Import batch');
  if (batch.status !== 'PREVIEWED') throw conflict(`Batch is already ${batch.status}`);
  const t = TARGETS[batch.target];
  if (!hasPermission(ctx.user, t.permission)) throw forbidden();
  if (duplicatePolicy === 'update' && !confirmOverwrite) throw badRequest('Updating existing master data requires explicit confirmation');
  if (duplicatePolicy === 'update' && !t.master) throw badRequest('Only master data can be updated from an import; transactions are never overwritten');
  const opts = { ...batch.options, duplicatePolicy };
  const { wb } = loadFile(opts.token);
  const rows = sheetRows(wb.Sheets[batch.sheetName]);
  const L = await buildLookups();
  const validated = await validateRows(batch.target, rows, opts.headerRow, batch.mapping, opts, L);
  const results = [];
  const records = [];
  const poGroups = new Map();
  const started = Date.now();

  await prisma.$transaction(async (tx) => {
    for (const rec of validated) {
      const importable = rec.status === 'VALID' || rec.status === 'WARNING' || (rec.status === 'DUPLICATE' && duplicatePolicy === 'update' && rec.existingId && t.master);
      if (!importable) {
        results.push({ rowNumber: rec.rowNumber, outcome: rec.status === 'ERROR' ? 'FAILED' : 'SKIPPED', message: rec.messages.join('; ') || rec.status, raw: rec.raw });
        continue;
      }
      const recCount = records.length;
      await tx.$executeRawUnsafe('SAVEPOINT import_row');
      try {
        await processRow(tx, ctx, batch.target, rec, opts, L, batch.id, records, poGroups);
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT import_row');
        results.push({ rowNumber: rec.rowNumber, outcome: 'SUCCESS', message: rec.messages.join('; ') });
      } catch (e) {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT import_row');
        records.length = recCount;
        results.push({ rowNumber: rec.rowNumber, outcome: 'FAILED', message: e.message, raw: rec.raw });
      }
    }
    // Grouped targets
    if (batch.target === 'customer-pos') {
      let unref = 0;
      for (const g of poGroups.values()) {
        await tx.$executeRawUnsafe('SAVEPOINT import_po');
        const recCount = records.length;
        try {
          let poNumber = g.poNumber;
          let referencePending = false;
          if (!poNumber) { unref++; poNumber = `${opts.unrefPrefix || 'UNREF'}-${batch.id}-${unref}`; referencePending = true; }
          const existing = await tx.customerPO.findFirst({ where: { customerId: g.customerId, poNumber } });
          let poId;
          if (existing) {
            // add new lines to an existing PO (duplicate lines were filtered during validation)
            const max = await tx.customerPOLine.aggregate({ where: { poId: existing.id }, _max: { lineNo: true } });
            let ln = max._max.lineNo || 0;
            for (const l of g.lines) {
              const item = await tx.item.findUnique({ where: { id: l.itemId } });
              const line = await tx.customerPOLine.create({ data: { poId: existing.id, lineNo: ++ln, itemId: l.itemId, orderQty: l.orderQty, unitWeight: item.unitWeight, qtyPerBox: item.qtyPerBox, coreType: item.coreType, mouldingType: item.mouldingType, poPrice: l.poPrice, committedDate: l.committedDate || addDays(existing.poDate, 15) } });
              records.push({ batchId: batch.id, entity: 'customerPOLine', entityId: String(line.id), action: 'CREATED' });
            }
            poId = existing.id;
          } else {
            const po = await poService.createPO(ctx, { poNumber, customerId: g.customerId, poDate: g.poDate, referencePending, lines: g.lines, allowOtherCustomerItems: true, remarks: 'Imported from workbook' }, { tx, importBatchId: batch.id });
            records.push({ batchId: batch.id, entity: 'customerPO', entityId: String(po.id), action: 'CREATED' });
            poId = po.id;
          }
          if (g.closed && opts.closedAsClosed) {
            await tx.customerPOLine.updateMany({ where: { poId }, data: { state: 'CLOSED', closedAt: new Date() } });
            await tx.customerPO.update({ where: { id: poId }, data: { state: 'CLOSED', closedAt: new Date(), closedById: ctx.user.id, closeReason: 'Imported with STATUS = CLOSED (no dispatch history in workbook)', shortClosed: true } });
          }
          await tx.$executeRawUnsafe('RELEASE SAVEPOINT import_po');
        } catch (e) {
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT import_po');
          records.length = recCount;
          for (const rn of g.rows) {
            const r = results.find((x) => x.rowNumber === rn);
            if (r) { r.outcome = 'FAILED'; r.message = `PO ${g.poNumber || '(no number)'}: ${e.message}`; }
          }
        }
      }
    }
    if (batch.target === 'dispatch-history' && poGroups.dispatches?.size) {
      for (const g of poGroups.dispatches.values()) {
        await tx.$executeRawUnsafe('SAVEPOINT import_dsp');
        const recCount = records.length;
        try {
          const d = await tx.dispatch.create({
            data: {
              dispatchNo: await nextDocNo(tx, 'DSP', g.date), dispatchDate: g.date, customerId: g.customerId, invoiceNo: g.billNo,
              remarks: 'Imported from DISPATCH register', importBatchId: batch.id, createdById: ctx.user.id, lines: { create: g.lines },
            },
          });
          records.push({ batchId: batch.id, entity: 'dispatch', entityId: String(d.id), action: 'CREATED' });
          for (const l of g.lines) await poService.postFg(tx, { itemId: l.itemId, txnDate: g.date, type: 'DISPATCH', qty: l.qty.negated(), refType: 'Dispatch', refId: d.id, userId: ctx.user.id });
          await tx.$executeRawUnsafe('RELEASE SAVEPOINT import_dsp');
        } catch (e) {
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT import_dsp');
          records.length = recCount;
          for (const rn of g.rows) { const r = results.find((x) => x.rowNumber === rn); if (r) { r.outcome = 'FAILED'; r.message = `Dispatch ${g.billNo || ''}: ${e.message}`; } }
        }
      }
    }
    if (batch.target === 'production-plan' && poGroups.planLines?.length) {
      const plan = await productionService.savePlan(ctx, { month: opts.month, name: opts.planName || `${batch.sheetName} ${opts.month}`, lines: poGroups.planLines }, { tx, importBatchId: batch.id });
      records.push({ batchId: batch.id, entity: 'productionPlan', entityId: String(plan.id), action: 'CREATED' });
    }
    if (records.length) await tx.importBatchRecord.createMany({ data: records.map((r) => ({ ...r, before: r.before ? JSON.parse(JSON.stringify(r.before, (k, x) => (typeof x === 'bigint' ? x.toString() : x))) : undefined })) });
    const ok = results.filter((r) => r.outcome === 'SUCCESS').length;
    const failed = results.filter((r) => r.outcome === 'FAILED').length;
    const skipped = results.filter((r) => r.outcome === 'SKIPPED').length;
    await tx.importError.deleteMany({ where: { batchId: batch.id } });
    await tx.importError.createMany({ data: results.filter((r) => r.outcome !== 'SUCCESS' || r.message).slice(0, 10000).map((r) => ({ batchId: batch.id, rowNumber: r.rowNumber, severity: r.outcome === 'FAILED' ? 'ERROR' : r.outcome === 'SKIPPED' ? 'SKIPPED' : 'WARNING', message: r.message || r.outcome, rawData: r.raw || undefined })) });
    await tx.importBatch.update({
      where: { id: batch.id },
      data: { status: failed && ok ? 'PARTIAL' : !ok && failed ? 'FAILED' : 'COMMITTED', successRows: ok, failedRows: failed, skippedRows: skipped, committedAt: new Date(), options: opts, summary: { ...batch.summary, durationMs: Date.now() - started, records: records.length } },
    });
    await audit(tx, ctx, { action: 'IMPORT_COMMIT', entity: 'importBatch', entityId: batch.id, module: 'import', after: { target: batch.target, sheet: batch.sheetName, ok, failed, skipped } });
  }, { timeout: 15 * 60 * 1000, maxWait: 20000 });

  setImmediate(() => { inventory.evaluateAllMaterialAlerts().catch(() => {}); poService.evaluatePoAlerts().catch(() => {}); });
  require('../../sockets/bus').publishChange('import', 'committed', { id: batch.id });
  return getBatch(batch.id);
}

// ───────────────────────────── rollback ─────────────────────────────

async function rollback(ctx, batchId, reason) {
  const batch = await prisma.importBatch.findUnique({ where: { id: Number(batchId) }, include: { records: { orderBy: { id: 'desc' } } } });
  if (!batch) throw notFound('Import batch');
  if (!['COMMITTED', 'PARTIAL'].includes(batch.status)) throw conflict(`Batch is ${batch.status} — nothing to roll back`);
  if (!reason || reason.trim().length < 3) throw badRequest('Reason is required');
  const blockers = [];
  await prisma.$transaction(async (tx) => {
    const reverseLedger = async (refType, refId, docModel) => {
      const txns = await tx.inventoryTransaction.findMany({ where: { refType, refId, type: { not: 'REVERSAL' }, reversalOfId: null } });
      for (const t of txns) {
        if (await tx.inventoryTransaction.findFirst({ where: { reversalOfId: t.id } })) continue;
        await tx.inventoryTransaction.create({ data: { materialId: t.materialId, locationId: t.locationId, txnDate: t.txnDate, type: 'REVERSAL', qty: D(t.qty).negated(), unitRate: t.unitRate, value: t.value ? D(t.value).negated() : null, refType, refId, heatId: t.heatId, remarks: `Import batch #${batch.id} rolled back: ${reason}`, reversalOfId: t.id, createdById: ctx.user.id } });
      }
      if (docModel) await tx[docModel].update({ where: { id: refId }, data: { status: 'REVERSED' } });
    };
    for (const r of batch.records) {
      const id = Number(r.entityId);
      switch (r.entity) {
        case 'materialInward':
          await reverseLedger('MaterialInward', id, 'materialInward');
          await tx.materialPriceHistory.updateMany({ where: { inwardId: id }, data: { isActive: false } });
          break;
        case 'materialConsumption': await reverseLedger('MaterialConsumption', id, 'materialConsumption'); break;
        case 'stockAdjustment':
          await reverseLedger('StockAdjustment', id, null);
          await tx.stockAdjustment.update({ where: { id }, data: { status: 'REJECTED' } });
          break;
        case 'inventoryTransaction': {
          const t = await tx.inventoryTransaction.findUnique({ where: { id: BigInt(id) } });
          if (t && t.type !== 'REVERSAL' && !(await tx.inventoryTransaction.findFirst({ where: { reversalOfId: t.id } }))) {
            await tx.inventoryTransaction.create({ data: { materialId: t.materialId, locationId: t.locationId, txnDate: t.txnDate, type: 'REVERSAL', qty: D(t.qty).negated(), refType: t.refType, refId: t.refId, remarks: `Import batch #${batch.id} rolled back: ${reason}`, reversalOfId: t.id, createdById: ctx.user.id } });
          }
          break;
        }
        case 'customerPO': {
          const lines = await tx.customerPOLine.findMany({ where: { poId: id }, include: { _count: { select: { dispatchLines: true, productionEntries: true } } } });
          if (lines.some((l) => l._count.dispatchLines || l._count.productionEntries)) { blockers.push(`PO #${id} has production/dispatch records`); break; }
          await tx.customerPO.delete({ where: { id } });
          break;
        }
        case 'customerPOLine': {
          const l = await tx.customerPOLine.findUnique({ where: { id }, include: { _count: { select: { dispatchLines: true, productionEntries: true } } } });
          if (!l) break;
          if (l._count.dispatchLines || l._count.productionEntries) { blockers.push(`PO line #${id} has production/dispatch records`); break; }
          await tx.customerPOLine.delete({ where: { id } });
          break;
        }
        case 'productionEntry': {
          const e = await tx.productionEntry.findUnique({ where: { id } });
          if (e && e.recordStatus === 'ACTIVE') {
            await tx.productionEntry.update({ where: { id }, data: { recordStatus: 'REVERSED', reversedAt: new Date(), reversalReason: `Import batch #${batch.id} rolled back: ${reason}` } });
            if (e.status === 'APPROVED') await poService.postFg(tx, { itemId: e.itemId, txnDate: e.entryDate, type: 'REVERSAL', qty: D(e.qty).negated(), refType: 'ProductionEntry', refId: e.id, remarks: 'Import rollback', userId: ctx.user.id });
          }
          break;
        }
        case 'qualityInspection': {
          const q = await tx.qualityInspection.findUnique({ where: { id } });
          if (q && q.recordStatus === 'ACTIVE') {
            await tx.qualityInspection.update({ where: { id }, data: { recordStatus: 'REVERSED' } });
            if (q.stage === 'FINAL' && D(q.rejectedQty).gt(0)) await poService.postFg(tx, { itemId: q.itemId, txnDate: q.inspectionDate, type: 'REVERSAL', qty: q.rejectedQty, refType: 'QualityInspection', refId: q.id, remarks: 'Import rollback', userId: ctx.user.id });
          }
          break;
        }
        case 'dispatch': {
          const d = await tx.dispatch.findUnique({ where: { id }, include: { lines: true } });
          if (d && d.status === 'ACTIVE') {
            await tx.dispatch.update({ where: { id }, data: { status: 'REVERSED', reversedAt: new Date(), reversalReason: `Import batch #${batch.id} rolled back: ${reason}` } });
            for (const l of d.lines) await poService.postFg(tx, { itemId: l.itemId, txnDate: d.dispatchDate, type: 'REVERSAL', qty: l.qty, refType: 'Dispatch', refId: d.id, remarks: 'Import rollback', userId: ctx.user.id });
          }
          break;
        }
        case 'rejectionRecord': await tx.rejectionRecord.delete({ where: { id } }).catch(() => {}); break;
        case 'defect': {
          await tx.$executeRawUnsafe('SAVEPOINT rb_defect');
          try { await tx.defect.delete({ where: { id } }); await tx.$executeRawUnsafe('RELEASE SAVEPOINT rb_defect'); } catch { await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT rb_defect'); }
          break;
        }
        case 'productionPlan': await tx.productionPlan.delete({ where: { id } }).catch(() => {}); break;
        case 'itemCoreWeight': await tx.itemCoreWeight.delete({ where: { id } }).catch(() => {}); break;
        case 'salaryStructure': await tx.salaryStructure.delete({ where: { id } }).catch(() => {}); break;
        case 'material': case 'vendor': case 'customer': case 'item': case 'employee': {
          if (r.action === 'UPDATED' && r.before) {
            const { id: _i, createdAt, updatedAt, uom, ...data } = r.before;
            for (const k of Object.keys(data)) if (data[k] && typeof data[k] === 'object' && !Array.isArray(data[k])) delete data[k];
            for (const k of ['joiningDate', 'leavingDate', 'deletedAt']) if (data[k]) data[k] = new Date(data[k]);
            await tx[r.entity].update({ where: { id }, data });
          } else {
            await tx.$executeRawUnsafe('SAVEPOINT rb_master');
            try {
              await tx[r.entity].delete({ where: { id } });
              await tx.$executeRawUnsafe('RELEASE SAVEPOINT rb_master');
            } catch {
              await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT rb_master');
              await tx[r.entity].update({ where: { id }, data: { deletedAt: new Date() } }); // referenced elsewhere → soft delete
            }
          }
          break;
        }
        default:
      }
    }
    if (blockers.length) throw conflict(`Rollback blocked: ${blockers.slice(0, 5).join('; ')}. Reverse those documents first.`);
    await tx.importBatch.update({ where: { id: batch.id }, data: { status: 'ROLLED_BACK', rolledBackAt: new Date(), rolledBackById: ctx.user.id } });
    await audit(tx, ctx, { action: 'IMPORT_ROLLBACK', entity: 'importBatch', entityId: batch.id, module: 'import', reason, after: { records: batch.records.length } });
  }, { timeout: 10 * 60 * 1000 });
  setImmediate(() => inventory.evaluateAllMaterialAlerts().catch(() => {}));
  require('../../sockets/bus').publishChange('import', 'rolledback', { id: batch.id });
  return getBatch(batch.id);
}

// ───────────────────────────── history ─────────────────────────────

async function listBatches() {
  return prisma.importBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, fileName: true, sheetName: true, target: true, status: true, totalRows: true, successRows: true, failedRows: true, skippedRows: true, createdAt: true, committedAt: true, rolledBackAt: true, createdById: true } });
}

async function getBatch(id) {
  const b = await prisma.importBatch.findUnique({ where: { id: Number(id) }, include: { errors: { orderBy: { rowNumber: 'asc' }, take: 2000 }, _count: { select: { records: true } } } });
  if (!b) throw notFound('Import batch');
  const { token, ...options } = b.options || {};
  return { ...b, options, recordCount: b._count.records };
}

async function errorReport(id) {
  const b = await prisma.importBatch.findUnique({ where: { id: Number(id) }, include: { errors: { orderBy: { rowNumber: 'asc' } } } });
  if (!b) throw notFound('Import batch');
  const rawKeys = [...new Set(b.errors.flatMap((e) => Object.keys(e.rawData || {})))];
  return buildExport({
    rows: b.errors, sheetName: 'Import report', title: `Import #${b.id} — ${b.fileName} / ${b.sheetName} (${b.target})`,
    columns: [{ header: 'Excel row', key: 'rowNumber' }, { header: 'Outcome', key: 'severity' }, { header: 'Message', key: 'message', width: 60 }, ...rawKeys.map((k) => ({ header: k, get: (r) => r.rawData?.[k] ?? '' }))],
  });
}

/** Remove uploaded files older than 2 days (called by a job). */
function cleanupUploads() {
  if (!fs.existsSync(IMPORT_DIR)) return;
  const cutoff = Date.now() - 2 * 86400000;
  for (const f of fs.readdirSync(IMPORT_DIR)) {
    const p = path.join(IMPORT_DIR, f);
    try { if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p); } catch (e) { logger.warn({ err: e }, 'import cleanup'); }
  }
}

module.exports = { inspect, preview, commit, rollback, listBatches, getBatch, errorReport, targetsInfo, suggestMapping, cleanupUploads };
