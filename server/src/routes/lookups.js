'use strict';
/** Auto-fill endpoints — selecting a master record returns everything the form needs. */
const router = require('express').Router();
const { prisma } = require('../config/prisma');
const { requireAnyPermission, hasPermission } = require('../middleware/auth');
const inventory = require('../services/inventoryService');
const po = require('../services/poService');
const production = require('../services/productionService');
const purchase = require('../services/purchaseService');
const resources = require('../services/resourceService');
const { asyncHandler, notFound, forbidden } = require('../utils/errors');

// Lightweight options for searchable dropdowns: /lookups/options/items?search=c04&customerId=3
const OPTION_SOURCES = {
  items: { model: 'item', label: (r) => r.name, sub: (r) => [r.code, r.customer?.name].filter(Boolean).join(' · '), search: ['name', 'code'], include: { customer: { select: { name: true } } }, filters: ['customerId'] },
  materials: { model: 'material', label: (r) => r.name, sub: (r) => `${r.code} · ${r.uom?.code}`, search: ['name', 'code'], include: { uom: true } },
  customers: { model: 'customer', label: (r) => r.name, sub: (r) => r.city || r.code, search: ['name', 'code'] },
  vendors: { model: 'vendor', label: (r) => r.name, sub: (r) => r.city || r.code, search: ['name', 'code'] },
  heats: { model: 'heat', label: (r) => r.heatNo, sub: (r) => r.heatDate?.toISOString().slice(0, 10), search: ['heatNo'], order: { heatDate: 'desc' }, noSoftDelete: true },
  defects: { model: 'defect', label: (r) => r.name, sub: (r) => [r.code, r.category].filter(Boolean).join(' · '), search: ['name', 'code', 'category'] },
  machines: { model: 'machine', label: (r) => r.name, sub: (r) => r.type || r.code, search: ['name', 'code'] },
  employees: { model: 'employee', label: (r) => r.name, sub: (r) => [r.employeeCode, r.designation].filter(Boolean).join(' · '), search: ['name', 'employeeCode'], resource: 'employees' },
  departments: { model: 'department', label: (r) => r.name, sub: (r) => r.code, search: ['name', 'code'] },
  uoms: { model: 'unitOfMeasure', label: (r) => r.code, sub: (r) => r.name, search: ['code', 'name'], noSoftDelete: true, order: { code: 'asc' } },
  'stock-locations': { model: 'stockLocation', label: (r) => r.name, sub: (r) => r.code, search: ['name', 'code'], noSoftDelete: true },
  'it-assets': { model: 'itAsset', label: (r) => r.name, sub: (r) => [r.assetTag, r.ipAddress].filter(Boolean).join(' · '), search: ['name', 'assetTag', 'hostname'], resource: 'it-assets' },
};

router.get('/options/:source', asyncHandler(async (req, res) => {
  const src = OPTION_SOURCES[req.params.source];
  if (!src) throw notFound('Option source');
  const resName = src.resource || req.params.source;
  if (!resources.canView(req.user, resources.getConfig(resName))) throw forbidden();
  const s = String(req.query.search || '').trim();
  const where = {};
  if (!src.noSoftDelete) where.deletedAt = null;
  if (s) where.OR = src.search.map((f) => ({ [f]: { contains: s, mode: 'insensitive' } }));
  for (const f of src.filters || []) if (req.query[f]) where[f] = Number(req.query[f]);
  if (req.query.ids) where.id = { in: String(req.query.ids).split(',').map(Number).filter(Boolean) };
  const rows = await prisma[src.model].findMany({ where, include: src.include, orderBy: src.order || { [src.search[0]]: 'asc' }, take: Math.min(100, Number(req.query.limit) || 30) });
  res.json(rows.map((r) => ({ value: r.id, label: src.label(r), sub: src.sub ? src.sub(r) : null })));
}));

router.get('/items/:id', requireAnyPermission('masters.view', 'production.view', 'po.view', 'dispatch.view', 'quality.view'), asyncHandler(async (req, res) => res.json(await production.itemContext(req.params.id))));
router.get('/materials/:id', requireAnyPermission('masters.view', 'inventory.view', 'purchase.view'), asyncHandler(async (req, res) => res.json(await inventory.materialContext(req.params.id))));
router.get('/vendors/:id', requireAnyPermission('masters.view', 'purchase.view', 'inventory.view'), asyncHandler(async (req, res) => {
  const v = await prisma.vendor.findUnique({ where: { id: Number(req.params.id) } });
  if (!v) throw notFound('Vendor');
  const recent = await prisma.materialInward.findMany({ where: { vendorId: v.id, status: 'ACTIVE' }, orderBy: { inwardDate: 'desc' }, take: 5, include: { material: { select: { name: true } } } });
  const openOrders = hasPermission(req.user, 'purchase.view') ? await purchase.openOrderLines({ vendorId: v.id, materialId: req.query.materialId }) : [];
  res.json({ ...v, recentInwards: recent, openOrderLines: openOrders });
}));
router.get('/po-lines', requireAnyPermission('po.view', 'dispatch.view', 'production.view'), asyncHandler(async (req, res) => res.json(await po.openLinesForPicker({ customerId: req.query.customerId, itemId: req.query.itemId, search: req.query.search, forProduction: req.query.forProduction === 'true' }))));
router.get('/po-lines/:id', requireAnyPermission('po.view', 'dispatch.view', 'production.view'), asyncHandler(async (req, res) => res.json(await po.lineContext(req.params.id))));
router.get('/purchase-order-lines', requireAnyPermission('purchase.view', 'inventory.inward.create'), asyncHandler(async (req, res) => res.json(await purchase.openOrderLines({ materialId: req.query.materialId, vendorId: req.query.vendorId }))));

module.exports = router;
