'use strict';
/**
 * Month-end closing stock statement (company sheet "Closing stock as on <date>").
 *
 *  RM sheet      : opening (stock as on previous closing) + inward − used = book stock;
 *                  physical stock is counted; DIFF = book − physical; AMOUNT = physical × rate.
 *  CASTING sheet : item, customer, qty × unit weight = total weight; value = total weight × casting rate (₹/kg).
 *
 * Everything is editable while the statement is a DRAFT. "Prefill" proposes values from the ERP
 * (previous closing, inventory ledger, purchase rates, finished-goods ledger) — the user can overwrite any cell.
 * Finalising locks the statement and can post the RM physical counts as an approved stock verification.
 */
const XLSX = require('xlsx');
const { prisma, Prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const { nextDocNo } = require('./sequenceService');
const inventory = require('./inventoryService');
const { D, num } = require('../utils/decimal');
const { badRequest, conflict, notFound } = require('../utils/errors');

const n = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const DEFAULT_CASTING_RATE = 105;
const addDays = (d, k) => new Date(d.getTime() + k * 86400000);
const ymd = (d) => d.toISOString().slice(0, 10);

function computeRm(l) {
  const opening = n(l.openingQty), inward = n(l.inwardQty), used = n(l.usedQty), physical = n(l.physicalQty), rate = n(l.rate);
  const hasBook = opening !== null || inward !== null || used !== null;
  const book = hasBook ? +((opening || 0) + (inward || 0) - (used || 0)).toFixed(3) : null;
  return {
    ...l, openingQty: opening, inwardQty: inward, usedQty: used, physicalQty: physical, rate,
    bookQty: book,
    diff: book !== null && physical !== null ? +(book - physical).toFixed(3) : null,
    amount: physical !== null && rate !== null ? +(physical * rate).toFixed(2) : null,
  };
}

function computeCasting(l, ratePerKg) {
  const qty = n(l.qty), uw = n(l.unitWeight);
  const weight = qty !== null && uw !== null ? +(qty * uw).toFixed(3) : null;
  return { ...l, qty, unitWeight: uw, totalWeight: weight, amount: weight !== null ? +(weight * ratePerKg).toFixed(2) : null };
}

function shape(c) {
  const rate = Number(c.castingRatePerKg);
  const rmLines = c.rmLines.map(computeRm);
  const castingLines = c.castingLines.map((l) => computeCasting(l, rate));
  const rmValue = +rmLines.reduce((a, l) => a + (l.amount || 0), 0).toFixed(2);
  const castingWeight = +castingLines.reduce((a, l) => a + (l.totalWeight || 0), 0).toFixed(3);
  const castingQty = +castingLines.reduce((a, l) => a + (l.qty || 0), 0).toFixed(3);
  const castingValue = +(castingWeight * rate).toFixed(2);
  return {
    ...c, castingRatePerKg: rate, rmLines, castingLines,
    totals: { rmValue, castingQty, castingWeight, castingValue, totalValue: +(rmValue + castingValue).toFixed(2) },
  };
}

const include = {
  rmLines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { material: { select: { id: true, name: true, uom: { select: { code: true } } } } } },
  castingLines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { item: { select: { id: true, name: true } } } },
};

async function list() {
  const rows = await prisma.closingStock.findMany({ include, orderBy: { asOn: 'desc' } });
  return rows.map(shape).map(({ rmLines, castingLines, ...c }) => ({ ...c, rmCount: rmLines.length, castingCount: castingLines.length }));
}

async function get(id) {
  const c = await prisma.closingStock.findUnique({ where: { id: Number(id) }, include });
  if (!c) throw notFound('Closing stock');
  return shape(c);
}

/** Suggested lines for a new statement as on `asOnStr` (YYYY-MM-DD). Nothing is saved. */
async function prefill(asOnStr) {
  const asOn = new Date(`${asOnStr}T00:00:00.000Z`);
  if (Number.isNaN(asOn.getTime())) throw badRequest('Invalid date');
  const prev = await prisma.closingStock.findFirst({ where: { asOn: { lt: asOn } }, orderBy: { asOn: 'desc' }, include });
  // period start: day after the previous closing, otherwise the first of the month
  const start = prev ? addDays(prev.asOn, 1) : new Date(Date.UTC(asOn.getUTCFullYear(), asOn.getUTCMonth(), 1));
  const openingDate = addDays(start, -1);

  const mov = await prisma.$queryRaw`
    SELECT material_id,
           SUM(CASE WHEN type = 'INWARD' THEN qty ELSE 0 END) AS inward,
           SUM(CASE WHEN type = 'CONSUMPTION' THEN -qty ELSE 0 END) AS used
    FROM inventory_transactions WHERE txn_date BETWEEN ${start} AND ${asOn} GROUP BY material_id`;
  const book = await prisma.$queryRaw`SELECT material_id, SUM(qty) AS qty FROM inventory_transactions WHERE txn_date <= ${openingDate} GROUP BY material_id`;
  const rates = await prisma.$queryRaw`
    SELECT DISTINCT ON (material_id) material_id, unit_rate FROM material_price_history
    WHERE is_active AND price_date <= ${asOn} ORDER BY material_id, price_date DESC, id DESC`;
  const M = new Map(mov.map((r) => [r.material_id, r]));
  const B = new Map(book.map((r) => [r.material_id, Number(r.qty)]));
  const R = new Map(rates.map((r) => [r.material_id, Number(r.unit_rate)]));
  const materials = await prisma.material.findMany({ where: { deletedAt: null, active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  const matName = new Map(materials.map((m) => [m.id, m.name]));

  const rmLines = [];
  const seen = new Set();
  const push = (materialId, name, opening, rate, remarks) => {
    const m = materialId ? M.get(materialId) : null;
    rmLines.push({
      materialId: materialId || null, name, openingQty: opening, remarks: remarks || null,
      inwardQty: m ? num(m.inward) : materialId ? 0 : null, usedQty: m ? num(m.used) : materialId ? 0 : null,
      physicalQty: null, rate: rate ?? (materialId ? R.get(materialId) ?? null : null),
    });
    if (materialId) seen.add(materialId);
  };
  if (prev) {
    for (const l of prev.rmLines) push(l.materialId, l.name, n(l.physicalQty) ?? computeRm(l).bookQty, n(l.rate));
  }
  for (const m of materials) {
    if (seen.has(m.id)) continue;
    const opening = prev ? null : (B.get(m.id) ?? null);
    if (!M.has(m.id) && !(opening && Math.abs(opening) > 0.0005)) continue; // no stock and no movement → leave out
    push(m.id, m.name, opening !== null ? +opening.toFixed(3) : null, null, prev ? 'Not in previous closing' : null);
  }

  // castings: finished-goods book stock on the date (good castings − dispatched)
  const fg = await prisma.$queryRaw`
    SELECT f.item_id, SUM(f.qty) AS qty, i.name, i.unit_weight, c.name AS customer
    FROM fg_transactions f JOIN items i ON i.id = f.item_id LEFT JOIN customers c ON c.id = i.customer_id
    WHERE f.txn_date <= ${asOn} GROUP BY f.item_id, i.name, i.unit_weight, c.name HAVING SUM(f.qty) > 0 ORDER BY c.name, i.name`;
  const castingLines = fg.map((r) => ({ itemId: r.item_id, name: r.name, customer: r.customer, qty: num(r.qty), unitWeight: num(r.unit_weight), remarks: null }));

  return {
    asOn: asOnStr, castingRatePerKg: prev ? Number(prev.castingRatePerKg) : DEFAULT_CASTING_RATE,
    basis: {
      previousClosing: prev ? { id: prev.id, closingNo: prev.closingNo, asOn: ymd(prev.asOn) } : null,
      periodFrom: ymd(start), periodTo: asOnStr,
      note: prev
        ? `Opening = physical stock of ${prev.closingNo} (${ymd(prev.asOn)}); inward/used from the ERP ledger ${ymd(start)} → ${asOnStr}; castings = finished-goods book stock.`
        : `No earlier closing: opening = ERP book stock on ${ymd(openingDate)}; inward/used from the ERP ledger ${ymd(start)} → ${asOnStr}; castings = finished-goods book stock.`,
    },
    rmLines: rmLines.map(computeRm),
    castingLines: castingLines.map((l) => computeCasting(l, prev ? Number(prev.castingRatePerKg) : DEFAULT_CASTING_RATE)),
    materialNames: Object.fromEntries(matName),
  };
}

const cleanRm = (l, i) => ({
  sortOrder: i, materialId: l.materialId ? Number(l.materialId) : null, name: String(l.name || '').trim(),
  openingQty: l.openingQty ?? null, inwardQty: l.inwardQty ?? null, usedQty: l.usedQty ?? null, physicalQty: l.physicalQty ?? null, rate: l.rate ?? null,
  remarks: l.remarks || null,
});
const cleanCasting = (l, i) => ({
  sortOrder: i, itemId: l.itemId ? Number(l.itemId) : null, name: String(l.name || '').trim(), customer: l.customer ? String(l.customer).trim() : null,
  qty: l.qty ?? null, unitWeight: l.unitWeight ?? null, remarks: l.remarks || null,
});

async function save(ctx, id, body) {
  const asOn = new Date(`${body.asOn}T00:00:00.000Z`);
  const rmLines = (body.rmLines || []).filter((l) => String(l.name || '').trim()).map(cleanRm);
  const castingLines = (body.castingLines || []).filter((l) => String(l.name || '').trim()).map(cleanCasting);
  const data = { asOn, castingRatePerKg: body.castingRatePerKg ?? DEFAULT_CASTING_RATE, remarks: body.remarks || null, updatedById: ctx.user.id };
  const saved = await prisma.$transaction(async (tx) => {
    const dup = await tx.closingStock.findFirst({ where: { asOn, ...(id ? { id: { not: Number(id) } } : {}) } });
    if (dup) throw conflict(`A closing stock as on ${body.asOn} already exists (${dup.closingNo})`);
    let c;
    if (id) {
      const before = await tx.closingStock.findUnique({ where: { id: Number(id) }, include });
      if (!before) throw notFound('Closing stock');
      if (before.status === 'FINAL') throw conflict('This closing stock is final — reopen it before editing');
      await tx.closingStockRmLine.deleteMany({ where: { closingId: before.id } });
      await tx.closingStockCastingLine.deleteMany({ where: { closingId: before.id } });
      c = await tx.closingStock.update({ where: { id: before.id }, data: { ...data, rmLines: { create: rmLines }, castingLines: { create: castingLines } }, include });
      await audit(tx, ctx, { action: 'UPDATE', entity: 'closingStock', entityId: c.id, module: 'inventory', before: shape(before).totals, after: shape(c).totals });
    } else {
      c = await tx.closingStock.create({ data: { ...data, closingNo: await nextDocNo(tx, 'CLS', asOn), createdById: ctx.user.id, rmLines: { create: rmLines }, castingLines: { create: castingLines } }, include });
      await audit(tx, ctx, { action: 'CREATE', entity: 'closingStock', entityId: c.id, module: 'inventory', after: shape(c).totals });
    }
    return c;
  });
  return shape(saved);
}

async function finalize(ctx, id, { postVerification = false } = {}) {
  const c = await get(id);
  if (c.status === 'FINAL') throw conflict('Already final');
  let verificationId = null;
  if (postVerification) {
    const lines = c.rmLines.filter((l) => l.materialId && l.physicalQty !== null).map((l) => ({ materialId: l.materialId, physicalQty: l.physicalQty, remarks: `Closing stock ${c.closingNo}` }));
    const unique = [...new Map(lines.map((l) => [l.materialId, l])).values()];
    if (unique.length) {
      const v = await inventory.createVerification(ctx, { verificationDate: c.asOn, remarks: `Closing stock ${c.closingNo} as on ${ymd(c.asOn)}`, postAdjustments: true, lines: unique });
      await inventory.decideVerification(ctx, v.id, true, `Closing stock ${c.closingNo} finalised`);
      verificationId = v.id;
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.closingStock.update({ where: { id: c.id }, data: { status: 'FINAL', finalizedById: ctx.user.id, finalizedAt: new Date(), verificationId } });
    await audit(tx, ctx, { action: 'APPROVE', entity: 'closingStock', entityId: c.id, module: 'inventory', after: { status: 'FINAL', verificationId } });
  });
  return get(id);
}

async function reopen(ctx, id, reason) {
  const c = await get(id);
  if (c.status !== 'FINAL') throw conflict('Not final');
  if (c.verificationId) throw conflict('Its physical counts were already posted to the stock ledger — correct stock with an adjustment instead');
  await prisma.$transaction(async (tx) => {
    await tx.closingStock.update({ where: { id: c.id }, data: { status: 'DRAFT', finalizedAt: null, finalizedById: null } });
    await audit(tx, ctx, { action: 'UPDATE', entity: 'closingStock', entityId: c.id, module: 'inventory', before: { status: 'FINAL' }, after: { status: 'DRAFT' }, reason });
  });
  return get(id);
}

async function remove(ctx, id) {
  const c = await get(id);
  if (c.status === 'FINAL') throw conflict('A final closing stock cannot be deleted');
  await prisma.$transaction(async (tx) => {
    await tx.closingStock.delete({ where: { id: c.id } });
    await audit(tx, ctx, { action: 'DELETE', entity: 'closingStock', entityId: c.id, module: 'inventory', before: c.totals });
  });
}

/** Excel in the company's two-sheet layout. */
async function exportXlsx(id) {
  const c = await get(id);
  const title = `CLOSING STOCK AS ON ${ymd(c.asOn).split('-').reverse().join('-')}`;
  const rm = [[title], [], ['ITEM', 'STOCK AS ON (opening)', 'INWARD', 'USED', 'STOCK', 'PHYSICAL STOCK', 'DIFF', 'RATE (rs)', 'AMOUNT (rs)']];
  for (const l of c.rmLines) rm.push([l.name, l.openingQty, l.inwardQty, l.usedQty, l.bookQty, l.physicalQty, l.diff, l.rate, l.amount]);
  rm.push([null, null, null, null, null, null, 'TOTAL', null, c.totals.rmValue], [], [],
    ['TOTAL RM STOCK (rs)', c.totals.rmValue], ['TOTAL CASTING STOCK (rs)', c.totals.castingValue], ['TOTAL AMT (rs)', c.totals.totalValue]);
  const cs = [[title], [], ['S.NO', 'ITEM', 'CUSTOMER', 'QTY (nos)', 'UNIT WT (kg)', 'TOTAL WT (kg)']];
  c.castingLines.forEach((l, i) => cs.push([i + 1, l.name, l.customer, l.qty, l.unitWeight, l.totalWeight]));
  cs.push([null, null, null, 'TOTAL WEIGHT (kg)', null, c.totals.castingWeight], [null, null, null, `TOTAL AMT (rs) @ ${c.castingRatePerKg}/kg`, null, c.totals.castingValue]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rm), 'RM');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cs), 'CASTING');
  return { buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), fileName: `Closing stock as on ${ymd(c.asOn)}.xlsx` };
}

module.exports = { list, get, prefill, save, finalize, reopen, remove, exportXlsx, computeRm, computeCasting, DEFAULT_CASTING_RATE };
