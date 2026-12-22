'use strict';
/**
 * Generic resource registry — drives /api/v1/resources/:resource (list, get, create, update,
 * soft-delete, restore, bulk save, export). Transactional documents (inward, dispatch, …) have their
 * own services and are NOT registered here, because they must never be edited in place.
 */
const { z, dec, decOpt, intOpt, id, idOpt, date, dateOpt, str, strOpt, bool, boolOpt } = require('../validators/common');
const { D } = require('../utils/decimal');

const MOULDING = z.enum(['HM', 'MM']);

const resources = {
  materials: {
    model: 'material', label: 'Material', module: 'masters', codePrefix: 'MAT', nameKey: 'name', softDelete: true,
    permissions: { view: ['masters.view', 'inventory.view'], write: 'masters.materials.manage' },
    searchFields: ['name', 'code', 'category'],
    sortable: ['name', 'code', 'category', 'minStock', 'createdAt'],
    defaultSort: { name: 'asc' },
    filters: { category: 'string', active: 'boolean', uomId: 'int', defaultVendorId: 'int' },
    include: { uom: true, defaultVendor: { select: { id: true, name: true } } },
    schema: z.object({
      code: strOpt(30), name: str(150), category: z.string().default('RAW_MATERIAL'), uomId: id(),
      minStock: decOpt({ min: 0 }), moderateFactor: decOpt({ min: 1 }), reorderTarget: decOpt({ min: 0 }),
      urgency: strOpt(20), gstPct: decOpt({ min: 0 }), hsnCode: strOpt(20), defaultVendorId: idOpt(),
      remarks: strOpt(), active: boolOpt(),
    }),
  },
  items: {
    model: 'item', label: 'Item', module: 'masters', codePrefix: 'ITM', nameKey: 'name', softDelete: true,
    permissions: { view: ['masters.view', 'production.view', 'po.view', 'dispatch.view', 'quality.view'], write: 'masters.items.manage' },
    searchFields: ['name', 'code', 'customer.name', 'drawingNo'],
    sortable: ['name', 'code', 'unitWeight', 'mouldingType', 'customer.name', 'createdAt'],
    defaultSort: { name: 'asc' },
    filters: { customerId: 'int', mouldingType: 'enum', moldType: 'string', coreRequired: 'boolean', active: 'boolean' },
    include: { customer: { select: { id: true, name: true } }, uom: true, coreWeights: true, parentItem: { select: { id: true, name: true } } },
    schema: z.object({
      code: strOpt(60), name: str(150), customerId: idOpt(), unitWeight: dec({ min: 0 }), qtyPerBox: z.coerce.number().int().min(1).default(1),
      rrWeight: decOpt({ min: 0 }), uomId: id(), moldType: strOpt(40), coreRequired: boolOpt(), coreType: strOpt(40),
      mouldingType: MOULDING.default('HM'), machining: boolOpt(), machiningNotes: strOpt(), parentItemId: idOpt(),
      drawingNo: strOpt(60), material: strOpt(60), remarks: strOpt(), active: boolOpt(),
    }),
    // BR-10, BR-11, BR-12 — computed, read-only fields
    transformOut: (row) => {
      const coreTotal = (row.coreWeights || []).reduce((a, c) => a.plus(D(c.coreWeight).times(c.coresPerCasting)), D(0));
      return {
        ...row,
        boxWeight: D(row.unitWeight).times(row.qtyPerBox || 1),
        coreWeightTotal: coreTotal,
        pouringWeight: row.rrWeight !== null && row.rrWeight !== undefined ? D(row.unitWeight).plus(D(row.rrWeight)) : null,
      };
    },
  },
  'item-core-weights': {
    model: 'itemCoreWeight', label: 'Item core weight', module: 'masters',
    permissions: { view: ['masters.view', 'production.view'], write: 'masters.items.manage' },
    searchFields: ['coreName', 'coreType', 'item.name'],
    sortable: ['coreName', 'coreWeight', 'item.name'],
    defaultSort: { id: 'asc' },
    filters: { itemId: 'int' },
    include: { item: { select: { id: true, name: true, code: true } } },
    schema: z.object({ itemId: id(), coreName: str(80), coreType: strOpt(40), coreWeight: dec({ min: 0 }), coresPerCasting: z.coerce.number().int().min(1).default(1), remarks: strOpt() }),
    transformOut: (row) => ({ ...row, totalCoreWeight: D(row.coreWeight).times(row.coresPerCasting) }),
  },
  customers: {
    model: 'customer', label: 'Customer', module: 'masters', codePrefix: 'CUS', nameKey: 'name', softDelete: true,
    permissions: { view: ['masters.view', 'po.view', 'dispatch.view'], write: 'masters.customers.manage' },
    searchFields: ['name', 'code', 'city', 'gstin'],
    sortable: ['name', 'code', 'city', 'createdAt'],
    defaultSort: { name: 'asc' },
    filters: { active: 'boolean', city: 'string', state: 'string' },
    include: { _count: { select: { items: true, pos: true } } },
    schema: z.object({
      code: strOpt(30), name: str(150), gstin: strOpt(20), contactPerson: strOpt(100), phone: strOpt(30),
      email: z.preprocess((v) => (v === '' ? null : v), z.string().email().nullable()).optional(),
      address: strOpt(), city: strOpt(80), state: strOpt(80), active: boolOpt(),
    }),
  },
  vendors: {
    model: 'vendor', label: 'Vendor', module: 'masters', codePrefix: 'VEN', nameKey: 'name', softDelete: true,
    permissions: { view: ['masters.view', 'purchase.view', 'inventory.view'], write: 'masters.vendors.manage' },
    searchFields: ['name', 'code', 'city', 'gstin'],
    sortable: ['name', 'code', 'city', 'rating', 'createdAt'],
    defaultSort: { name: 'asc' },
    filters: { active: 'boolean', city: 'string' },
    include: { _count: { select: { inwards: true, purchaseOrders: true } } },
    schema: z.object({
      code: strOpt(30), name: str(150), gstin: strOpt(20), contactPerson: strOpt(100), phone: strOpt(30),
      email: z.preprocess((v) => (v === '' ? null : v), z.string().email().nullable()).optional(),
      address: strOpt(), city: strOpt(80), paymentTermsDays: intOpt(), rating: intOpt(), active: boolOpt(),
    }),
  },
  uoms: {
    model: 'unitOfMeasure', label: 'Unit of measure', module: 'masters',
    permissions: { view: ['masters.view'], write: 'masters.other.manage' },
    searchFields: ['code', 'name'], sortable: ['code', 'name'], defaultSort: { code: 'asc' },
    schema: z.object({ code: str(10).transform((s) => s.toUpperCase()), name: str(50), aliases: z.array(z.string()).default([]) }),
  },
  defects: {
    model: 'defect', label: 'Defect', module: 'masters', codePrefix: 'DEF', softDelete: true,
    permissions: { view: ['masters.view', 'quality.view'], write: 'masters.other.manage' },
    searchFields: ['code', 'name', 'category'], sortable: ['code', 'name', 'category'], defaultSort: { name: 'asc' },
    filters: { category: 'string', active: 'boolean' },
    schema: z.object({ code: strOpt(20), name: str(100), category: strOpt(50), description: strOpt(), active: boolOpt() }),
  },
  heats: {
    model: 'heat', label: 'Heat', module: 'masters',
    permissions: { view: ['masters.view', 'production.view', 'inventory.view', 'quality.view'], write: ['masters.other.manage', 'production.entry.create', 'inventory.consumption.create'] },
    searchFields: ['heatNo', 'grade', 'remarks'], sortable: ['heatNo', 'heatDate', 'liquidMetalKg'], defaultSort: { heatDate: 'desc' },
    filters: { heatDate: 'dateRange', furnaceId: 'int' },
    include: { furnace: { select: { id: true, name: true } }, _count: { select: { consumptions: true, productionEntries: true } } },
    schema: z.object({ heatNo: str(40), heatDate: date(), furnaceId: idOpt(), shift: strOpt(10), tapTemperature: decOpt(), liquidMetalKg: decOpt({ min: 0 }), grade: strOpt(40), remarks: strOpt() }),
  },
  machines: {
    model: 'machine', label: 'Machine', module: 'masters', codePrefix: 'MCH', softDelete: true,
    permissions: { view: ['masters.view', 'production.view'], write: 'masters.other.manage' },
    searchFields: ['code', 'name', 'type'], sortable: ['code', 'name', 'type', 'capacityKgPerDay'], defaultSort: { code: 'asc' },
    filters: { type: 'string', status: 'string', departmentId: 'int' },
    include: { department: { select: { id: true, name: true } } },
    schema: z.object({ code: strOpt(20), name: str(100), type: strOpt(50), departmentId: idOpt(), capacityKgPerDay: decOpt({ min: 0 }), status: z.string().default('ACTIVE'), remarks: strOpt() }),
  },
  departments: {
    model: 'department', label: 'Department', module: 'masters', softDelete: true,
    permissions: { view: ['masters.view'], write: 'masters.other.manage' },
    searchFields: ['code', 'name'], sortable: ['code', 'name'], defaultSort: { name: 'asc' },
    schema: z.object({ code: str(20).transform((s) => s.toUpperCase()), name: str(100), description: strOpt(), active: boolOpt() }),
  },
  'stock-locations': {
    model: 'stockLocation', label: 'Stock location', module: 'masters',
    permissions: { view: ['masters.view', 'inventory.view'], write: 'masters.other.manage' },
    searchFields: ['code', 'name'], sortable: ['code', 'name'], defaultSort: { code: 'asc' },
    schema: z.object({ code: str(20).transform((s) => s.toUpperCase()), name: str(100), isDefault: boolOpt(), active: boolOpt() }),
  },
  // ───── HR ─────
  employees: {
    model: 'employee', label: 'Employee', module: 'hr', codePrefix: 'EMP', nameKeyField: 'nameKey', nameKey: 'name', nameKeyNotUnique: true, softDelete: true,
    permissions: { view: ['hr.view'], write: 'hr.manage' },
    searchFields: ['name', 'employeeCode', 'designation', 'phone'],
    sortable: ['name', 'employeeCode', 'designation', 'status', 'joiningDate'], defaultSort: { name: 'asc' },
    filters: { status: 'enum', departmentId: 'int', designation: 'string', reportType: 'string', salaryType: 'string' },
    include: { department: { select: { id: true, name: true } } },
    codeField: 'employeeCode',
    schema: z.object({
      employeeCode: strOpt(20), name: str(120), designation: strOpt(80), departmentId: idOpt(), reportType: strOpt(30), salaryType: strOpt(20),
      status: z.enum(['ACTIVE', 'RESIGNED', 'TERMINATED', 'ON_LEAVE']).default('ACTIVE'), joiningDate: dateOpt(), leavingDate: dateOpt(),
      phone: strOpt(30), address: strOpt(), pfApplicable: boolOpt(), esiApplicable: boolOpt(), pfNumber: strOpt(40), esiNumber: strOpt(40), remarks: strOpt(),
    }),
  },
  'salary-structures': {
    model: 'salaryStructure', label: 'Salary structure', module: 'hr',
    permissions: { view: ['hr.salary.view'], write: 'hr.salary.manage' },
    searchFields: ['employee.name', 'rateUnit'], sortable: ['effectiveFrom', 'salaryRate', 'employee.name'], defaultSort: { effectiveFrom: 'desc' },
    filters: { employeeId: 'int', rateUnit: 'string' },
    include: { employee: { select: { id: true, name: true, employeeCode: true } } },
    schema: z.object({
      employeeId: id(), effectiveFrom: date(), salaryRate: dec({ min: 0 }), rateUnit: z.enum(['PER_DAY', 'PER_MONTH', 'PER_KG', 'PER_PIECE']).default('PER_DAY'),
      workingHours: decOpt({ min: 0 }), otType: strOpt(20), otRate: decOpt({ min: 0 }), transportAllowance: decOpt({ min: 0 }),
      hra: decOpt({ min: 0 }), conveyance: decOpt({ min: 0 }), otherAllowance: decOpt({ min: 0 }), remarks: strOpt(),
    }),
  },
  attendance: {
    model: 'attendance', label: 'Attendance', module: 'hr',
    permissions: { view: ['hr.view'], write: 'hr.attendance.manage' },
    searchFields: ['employee.name', 'remarks'], sortable: ['date', 'status', 'employee.name'], defaultSort: { date: 'desc' },
    filters: { employeeId: 'int', status: 'enum', date: 'dateRange' },
    include: { employee: { select: { id: true, name: true, employeeCode: true, designation: true } } },
    schema: z.object({
      employeeId: id(), date: date(), status: z.enum(['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY', 'WEEKLY_OFF']),
      hoursWorked: decOpt({ min: 0 }), otHours: decOpt({ min: 0 }), outputQty: decOpt({ min: 0 }), remarks: strOpt(),
    }),
  },
  // ───── SQPDCM inputs ─────
  'safety-incidents': {
    model: 'safetyIncident', label: 'Safety incident', module: 'safety',
    permissions: { view: ['safety.view'], write: 'safety.manage' },
    searchFields: ['description', 'location', 'reportedBy'], sortable: ['incidentDate', 'type', 'severity'], defaultSort: { incidentDate: 'desc' },
    filters: { type: 'enum', severity: 'enum', incidentDate: 'dateRange' },
    schema: z.object({
      incidentDate: date(), type: z.enum(['ACCIDENT', 'INCIDENT', 'NEAR_MISS']), severity: z.enum(['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('LOW'),
      location: strOpt(100), description: str(2000), personsInvolved: strOpt(), actionTaken: strOpt(), reportedBy: strOpt(100),
    }),
  },
  'management-kpis': {
    model: 'managementKpi', label: 'Management KPI', module: 'analytics',
    permissions: { view: ['analytics.view', 'dashboard.view'], write: 'kpi.manage' },
    searchFields: ['name', 'notes'], sortable: ['periodStart', 'name'], defaultSort: { periodStart: 'desc' },
    schema: z.object({ name: str(100), periodStart: date(), periodEnd: date(), value: dec(), target: decOpt(), unit: strOpt(20), higherIsBetter: boolOpt(), notes: strOpt() }),
  },
  'production-targets': {
    model: 'productionTarget', label: 'Production target', module: 'production',
    permissions: { view: ['production.view', 'analytics.view'], write: 'production.plan.manage' },
    searchFields: ['remarks'], sortable: ['periodStart', 'periodType'], defaultSort: { periodStart: 'desc' },
    filters: { periodType: 'string', mouldingType: 'enum' },
    schema: z.object({ periodType: z.literal('MONTH').default('MONTH'), periodStart: z.preprocess((v) => (typeof v === 'string' && /^\d{4}-\d{2}$/.test(v) ? `${v}-01` : v), date()).transform((d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))), mouldingType: MOULDING.nullable().optional(), targetWeight: decOpt({ min: 0 }), targetQty: decOpt({ min: 0 }), remarks: strOpt() }),
  },
  // ───── IT (restricted) ─────
  'it-assets': {
    model: 'itAsset', label: 'IT asset', module: 'it', codePrefix: 'AST', codeField: 'assetTag', softDelete: true,
    permissions: { view: ['it.view'], write: 'it.manage' },
    searchFields: ['assetTag', 'name', 'hostname', 'ipAddress', 'os', 'location'], sortable: ['assetTag', 'name', 'category', 'status', 'warrantyUntil'], defaultSort: { assetTag: 'asc' },
    filters: { category: 'string', status: 'enum', location: 'string' },
    include: { _count: { select: { services: true } } },
    schema: z.object({
      assetTag: strOpt(30), name: str(100), category: str(30), hostname: strOpt(100),
      ipAddress: z.preprocess((v) => (v === '' ? null : v), z.string().regex(/^[0-9a-fA-F:.]+$/, 'Invalid IP address').nullable()).optional(),
      macAddress: strOpt(20), os: strOpt(80), cpu: strOpt(80), ramGb: intOpt(), storageGb: intOpt(), diskUsedPct: decOpt({ min: 0 }), location: strOpt(80),
      manufacturer: strOpt(80), model: strOpt(80), serialNo: strOpt(80), status: z.enum(['ACTIVE', 'IN_REPAIR', 'SPARE', 'RETIRED']).default('ACTIVE'),
      purchaseDate: dateOpt(), warrantyUntil: dateOpt(), notes: strOpt(),
    }),
  },
  'app-services': {
    model: 'appService', label: 'Application service', module: 'it',
    permissions: { view: ['it.view'], write: 'it.manage' },
    searchFields: ['name', 'url', 'version'], sortable: ['name', 'status', 'lastCheckedAt'], defaultSort: { name: 'asc' },
    filters: { serviceType: 'string', status: 'enum', hostAssetId: 'int' },
    include: { hostAsset: { select: { id: true, name: true, ipAddress: true } } },
    schema: z.object({ name: str(100), hostAssetId: idOpt(), serviceType: str(30), url: strOpt(), port: intOpt(), version: strOpt(40), monitor: boolOpt(), notes: strOpt() }),
  },
  'software-licenses': {
    model: 'softwareLicense', label: 'Software licence', module: 'it',
    permissions: { view: ['it.view'], write: 'it.manage' },
    searchFields: ['name', 'vendor', 'reference'], sortable: ['name', 'expiresOn', 'seats'], defaultSort: { expiresOn: 'asc' },
    schema: z.object({ name: str(100), vendor: strOpt(100), licenseType: strOpt(40), seats: intOpt(), seatsUsed: intOpt(), reference: strOpt(100), purchasedOn: dateOpt(), expiresOn: dateOpt(), cost: decOpt({ min: 0 }), notes: strOpt() }),
  },
  'backup-records': {
    model: 'backupRecord', label: 'Backup record', module: 'it',
    permissions: { view: ['it.view'], write: 'it.manage' },
    searchFields: ['location', 'message'], sortable: ['startedAt', 'status'], defaultSort: { startedAt: 'desc' },
    filters: { status: 'enum' },
    schema: z.object({
      startedAt: z.coerce.date(), finishedAt: z.preprocess((v) => (v === '' ? null : v), z.coerce.date().nullable()).optional(),
      status: z.enum(['SUCCESS', 'FAILED', 'RUNNING']), backupType: z.string().default('FULL'),
      sizeBytes: z.preprocess((v) => (v === '' || v === null || v === undefined ? null : BigInt(v)), z.bigint().nullable()).optional(),
      location: strOpt(), message: strOpt(),
    }),
  },
  'maintenance-records': {
    model: 'maintenanceRecord', label: 'Maintenance record', module: 'it',
    permissions: { view: ['it.view'], write: 'it.manage' },
    searchFields: ['description', 'performedBy', 'asset.name'], sortable: ['maintenanceDate', 'nextDueDate', 'type'], defaultSort: { maintenanceDate: 'desc' },
    filters: { assetId: 'int', type: 'string' },
    include: { asset: { select: { id: true, name: true, assetTag: true } } },
    schema: z.object({ assetId: idOpt(), maintenanceDate: date(), type: str(30), description: str(2000), performedBy: strOpt(100), cost: decOpt({ min: 0 }), nextDueDate: dateOpt() }),
  },
};

module.exports = { resources, bool };
