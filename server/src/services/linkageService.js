/**
 * Linkage — how the ERP entities connect, with live record counts, and a heat trace that follows
 * one heat through every module (raw material → heat → production → quality → PO → dispatch).
 * HR / salary entities are deliberately not part of this map.
 */
const { prisma } = require('../config/prisma');
const { normalizeHeatCode } = require('../utils/heatCode');
const { notFound, badRequest } = require('../utils/errors');
const { num } = require('../utils/decimal');

const { hasPermission } = require('../middleware/auth');
const can = (user, ...perms) => perms.some((p) => hasPermission(user, p));

/** Entities (nodes) grouped in lanes, and the relations (edges) between them. `perm` gates the count. */
const NODES = [
  { id: 'vendor', label: 'Vendor', lane: 0, model: 'vendor', perm: ['masters.view', 'purchase.view'], to: '/master-data', desc: 'Raw-material suppliers' },
  { id: 'purchaseOrder', label: 'Purchase order', lane: 0, model: 'purchaseOrder', perm: ['purchase.view'], to: '/purchase', desc: 'Material ordered from a vendor' },
  { id: 'material', label: 'Raw material', lane: 0, model: 'material', perm: ['masters.view', 'inventory.view'], to: '/inventory', desc: 'Scrap, pig iron, alloys, consumables' },
  { id: 'inward', label: 'RM inward', lane: 0, model: 'materialInward', perm: ['inventory.view'], to: '/store', desc: 'Material received (qty, rate, amount)' },
  { id: 'consumption', label: 'RM used', lane: 1, model: 'materialConsumption', perm: ['inventory.view'], to: '/store', desc: 'Material charged into a heat' },
  { id: 'heat', label: 'Heat', lane: 1, model: 'heat', perm: ['production.view', 'inventory.view', 'quality.view'], to: '/analytics/production', desc: 'One furnace melt — heat number DDMYY-NN' },
  { id: 'closingStock', label: 'Closing stock', lane: 1, model: 'closingStock', perm: ['inventory.view'], to: '/inventory/closing-stock', desc: 'Month-end RM + casting count' },
  { id: 'customer', label: 'Customer', lane: 2, model: 'customer', perm: ['masters.view', 'po.view', 'dispatch.view'], to: '/master-data', desc: 'Buyer of castings' },
  { id: 'item', label: 'Item (casting)', lane: 2, model: 'item', perm: ['masters.view', 'production.view'], to: '/master-data', desc: 'Unit weight, box qty, RR weight, HM/MM' },
  { id: 'customerPo', label: 'Customer PO', lane: 2, model: 'customerPO', perm: ['po.view'], to: '/purchase-orders', desc: 'Order received from a customer' },
  { id: 'poLine', label: 'PO line', lane: 2, model: 'customerPOLine', perm: ['po.view'], to: '/purchase-orders', desc: 'Item + ordered qty + rate' },
  { id: 'target', label: 'Monthly target', lane: 3, model: 'productionTarget', perm: ['production.view', 'analytics.view'], to: '/production/targets', desc: 'Fixed kg target per month' },
  { id: 'production', label: 'Production entry', lane: 3, model: 'productionEntry', perm: ['production.view'], to: '/production/entries', desc: 'Item + date + heat + qty poured' },
  { id: 'fg', label: 'Finished-goods ledger', lane: 3, model: 'fgTransaction', perm: ['inventory.view', 'production.view'], to: '/inventory', desc: '+ production, − rejection, − dispatch' },
  { id: 'inspection', label: 'Quality inspection', lane: 4, model: 'qualityInspection', perm: ['quality.view'], to: '/quality/inspections', desc: 'Stage, inspected, accepted, rejected' },
  { id: 'rejection', label: 'Rejection record', lane: 4, model: 'rejectionRecord', perm: ['quality.view'], to: '/analytics/quality', desc: 'Qty per defect + root cause + action' },
  { id: 'defect', label: 'Defect', lane: 4, model: 'defect', perm: ['quality.view', 'masters.view'], to: '/master-data', desc: 'Sand fall, blow hole, …' },
  { id: 'dispatch', label: 'Dispatch', lane: 5, model: 'dispatch', perm: ['dispatch.view'], to: '/dispatch', desc: 'Invoice / challan to a customer' },
  { id: 'dispatchLine', label: 'Dispatch line', lane: 5, model: 'dispatchLine', perm: ['dispatch.view'], to: '/dispatch', desc: 'Item + qty + weight (+ PO line)' },
];

const EDGES = [
  ['vendor', 'purchaseOrder', 'places', 'vendor_id'], ['purchaseOrder', 'inward', 'received as', 'purchase_order_line_id'], ['vendor', 'inward', 'supplies', 'vendor_id'],
  ['material', 'inward', 'received', 'material_id'], ['material', 'consumption', 'charged', 'material_id'], ['consumption', 'heat', 'melted in', 'heat_id'],
  ['material', 'closingStock', 'counted in', 'material_id'], ['item', 'closingStock', 'castings counted', 'item_id'],
  ['customer', 'item', 'owns', 'customer_id'], ['customer', 'customerPo', 'issues', 'customer_id'], ['customerPo', 'poLine', 'contains', 'po_id'], ['item', 'poLine', 'ordered as', 'item_id'],
  ['heat', 'production', 'poured into', 'heat_id'], ['item', 'production', 'cast as', 'item_id'], ['poLine', 'production', 'produced for', 'po_line_id'], ['target', 'production', 'measured against', 'month'],
  ['production', 'fg', 'adds stock', 'ref_id'], ['production', 'inspection', 'inspected in', 'production_entry_id'], ['heat', 'inspection', 'traced by', 'heat_id'],
  ['inspection', 'rejection', 'records', 'inspection_id'], ['defect', 'rejection', 'classifies', 'defect_id'], ['inspection', 'fg', 'removes rejects', 'ref_id'],
  ['customer', 'dispatch', 'receives', 'customer_id'], ['dispatch', 'dispatchLine', 'contains', 'dispatch_id'], ['poLine', 'dispatchLine', 'fulfilled by', 'po_line_id'],
  ['item', 'dispatchLine', 'shipped as', 'item_id'], ['dispatchLine', 'fg', 'reduces stock', 'ref_id'],
];

async function map(user) {
  const nodes = await Promise.all(NODES.map(async (n) => {
    const allowed = can(user, ...n.perm);
    let count = null;
    if (allowed) {
      try { count = await prisma[n.model].count(); } catch { count = null; }
    }
    return { id: n.id, label: n.label, lane: n.lane, desc: n.desc, to: allowed ? n.to : null, count, allowed };
  }));
  return { nodes, edges: EDGES.map(([from, to, label, key]) => ({ from, to, label, key })) };
}

/** Everything connected to one heat number. */
async function traceHeat(user, heatNoRaw) {
  const raw = String(heatNoRaw || '').trim().toUpperCase();
  if (!raw) throw badRequest('Enter a heat number');
  const norm = normalizeHeatCode ? normalizeHeatCode(raw)?.fixed || raw : raw;
  const heat = await prisma.heat.findFirst({ where: { heatNo: { in: [...new Set([raw, norm])] } } })
    || await prisma.heat.findFirst({ where: { heatNo: { startsWith: raw } }, orderBy: { heatNo: 'asc' } });
  if (!heat) throw notFound(`Heat ${raw}`);
  const showInv = can(user, 'inventory.view');
  const showQ = can(user, 'quality.view');
  const showD = can(user, 'dispatch.view');
  const [consumption, entries, inspections] = await Promise.all([
    showInv ? prisma.materialConsumption.findMany({ where: { heatId: heat.id, status: 'ACTIVE' }, include: { material: { select: { id: true, name: true, uom: { select: { code: true } } } } }, orderBy: { id: 'asc' } }) : [],
    prisma.productionEntry.findMany({
      where: { heatId: heat.id, recordStatus: 'ACTIVE' },
      include: { item: { select: { id: true, name: true, qtyPerBox: true, customer: { select: { id: true, name: true } } } }, poLine: { select: { id: true, po: { select: { id: true, poNumber: true } } } } },
      orderBy: { entryDate: 'asc' },
    }),
    showQ ? prisma.qualityInspection.findMany({ where: { heatId: heat.id, recordStatus: 'ACTIVE' }, include: { item: { select: { id: true, name: true } }, rejections: { include: { defect: { select: { id: true, name: true } } } } }, orderBy: { inspectionDate: 'asc' } }) : [],
  ]);
  const poLineIds = [...new Set(entries.map((e) => e.poLineId).filter(Boolean))];
  const dispatches = showD && poLineIds.length ? await prisma.dispatchLine.findMany({
    where: { poLineId: { in: poLineIds }, dispatch: { status: 'ACTIVE', dispatchDate: { gte: heat.heatDate } } },
    include: { dispatch: { select: { id: true, dispatchNo: true, dispatchDate: true, invoiceNo: true, customer: { select: { name: true } } } }, item: { select: { name: true } }, poLine: { select: { po: { select: { poNumber: true } } } } },
    orderBy: { dispatch: { dispatchDate: 'asc' } }, take: 50,
  }) : [];
  const produced = entries.reduce((a, e) => a + num(e.qty), 0);
  const rejected = inspections.reduce((a, i) => a + num(i.rejectedQty), 0);
  const charged = consumption.reduce((a, c) => a + num(c.qty), 0);
  return {
    heat: { id: heat.id, heatNo: heat.heatNo, date: heat.heatDate, grade: heat.grade, liquidMetalKg: heat.liquidMetalKg !== null ? num(heat.liquidMetalKg) : null },
    summary: { materials: consumption.length, charged: +charged.toFixed(2), entries: entries.length, castings: produced, rejected, inspections: inspections.length, dispatchLines: dispatches.length, items: new Set(entries.map((e) => e.itemId)).size },
    hidden: [!showInv && 'raw material', !showQ && 'quality', !showD && 'dispatch'].filter(Boolean),
    consumption: consumption.map((c) => ({ id: c.id, date: c.consumptionDate, material: c.material.name, materialId: c.material.id, qty: num(c.qty), uom: c.material.uom?.code })),
    production: entries.map((e) => ({
      id: e.id, entryNo: e.entryNo, date: e.entryDate, itemId: e.itemId, item: e.item.name, customer: e.item.customer?.name, po: e.poLine?.po.poNumber || e.poRef, poId: e.poLine?.po.id || null,
      qty: num(e.qty), poured: e.boxes, unitWeight: num(e.unitWeight), weight: +(num(e.qty) * num(e.unitWeight)).toFixed(2), mouldingType: e.mouldingType,
    })),
    inspections: inspections.map((i) => ({
      id: i.id, inspectionNo: i.inspectionNo, date: i.inspectionDate, item: i.item.name, stage: i.stage, inspected: num(i.inspectedQty), rejected: num(i.rejectedQty),
      defects: i.rejections.map((r) => ({ defect: r.defect.name, qty: num(r.qty), rootCause: r.rootCause, action: r.correctiveAction })),
    })),
    dispatches: dispatches.map((l) => ({ id: l.id, dispatchId: l.dispatch.id, dispatchNo: l.dispatch.dispatchNo, date: l.dispatch.dispatchDate, invoiceNo: l.dispatch.invoiceNo, customer: l.dispatch.customer.name, item: l.item.name, po: l.poLine?.po.poNumber, qty: num(l.qty), weight: num(l.weight) })),
  };
}

module.exports = { map, traceHeat };
