'use strict';
/**
 * Permission catalog. Routes declare the permission they require; roles own sets of permissions
 * (editable in Administration → Roles). Keys are stable identifiers — do not rename casually.
 */
const PERMISSIONS = {
  // General
  'dashboard.view': 'View own department dashboard',
  'analytics.view': 'View cross-department management analytics',
  'reports.view': 'View reports',
  // Master data
  'masters.view': 'View master data',
  'masters.materials.manage': 'Create/edit materials',
  'masters.items.manage': 'Create/edit items and core weights',
  'masters.customers.manage': 'Create/edit customers',
  'masters.vendors.manage': 'Create/edit vendors',
  'masters.other.manage': 'Create/edit UOM, defects, heats, machines, departments, locations',
  // Inventory / store
  'inventory.view': 'View stock, ledger and inventory analytics',
  'inventory.inward.create': 'Record material inward',
  'inventory.consumption.create': 'Record material consumption',
  'inventory.adjust.create': 'Request stock adjustments',
  'inventory.adjust.approve': 'Approve stock adjustments',
  'inventory.transfer.create': 'Record stock transfers',
  'inventory.verify.create': 'Enter physical stock verification',
  'inventory.verify.approve': 'Approve stock verification and post variance',
  'inventory.reverse': 'Reverse inventory transactions',
  // Purchase
  'purchase.view': 'View purchase requests, orders and analytics',
  'purchase.request.create': 'Create purchase requests',
  'purchase.request.approve': 'Approve purchase requests',
  'purchase.order.manage': 'Create/edit purchase orders',
  'purchase.order.approve': 'Approve purchase orders',
  'prices.view': 'View material price history and valuation',
  // Customer POs
  'po.view': 'View customer purchase orders',
  'po.manage': 'Create/edit customer POs and lines',
  'po.close': 'Close / short-close customer POs',
  'po.adjust': 'Request controlled quantity adjustments on PO lines',
  'po.adjust.approve': 'Approve PO quantity adjustments',
  // Production
  'production.view': 'View production data',
  'production.entry.create': 'Record production entries',
  'production.entry.approve': 'Approve production entries',
  'production.entry.edit': 'Correct production entries (audited)',
  'production.plan.manage': 'Manage production plans and targets',
  'production.reverse': 'Reverse production entries',
  // Quality
  'quality.view': 'View quality data',
  'quality.inspection.create': 'Record inspections and rejections',
  'quality.reverse': 'Reverse inspections',
  // Dispatch
  'dispatch.view': 'View dispatches',
  'dispatch.create': 'Record dispatch batches',
  'dispatch.override': 'Dispatch beyond pending quantity (with reason)',
  'dispatch.reverse': 'Reverse dispatch batches',
  // HR
  'hr.view': 'View employee master (without pay data)',
  'hr.manage': 'Create/edit employees',
  'hr.salary.view': 'View salary structures and wage data',
  'hr.salary.manage': 'Edit salary structures',
  'hr.attendance.manage': 'Record attendance and overtime',
  // IT
  'it.view': 'View infrastructure workspace',
  'it.manage': 'Manage infrastructure records',
  // SQPDCM inputs
  'safety.view': 'View safety incidents',
  'safety.manage': 'Record safety incidents',
  'kpi.manage': 'Maintain management KPIs',
  // Alerts
  'alerts.view': 'View alerts for own departments',
  'alerts.manage': 'Acknowledge / resolve alerts',
  // Data exchange
  'import.run': 'Run Excel imports',
  'import.rollback': 'Roll back import batches',
  'export.run': 'Export data to Excel / CSV',
  // Administration
  'admin.users': 'Manage users',
  'admin.roles': 'Manage roles and permissions',
  'admin.settings': 'Manage system settings',
  'audit.view': 'View audit trail',
  'finance.view': 'View revenue, expenditure, labour cost totals and margin',
};

const ALL = Object.keys(PERMISSIONS);
const pick = (...prefixes) => ALL.filter((k) => prefixes.some((p) => k === p || k.startsWith(p + '.')));

const base = ['dashboard.view', 'reports.view', 'masters.view', 'alerts.view', 'export.run'];

/** Default roles. Department codes are used for notification routing. */
const ROLES = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', dept: 'IT', permissions: ALL },
  {
    code: 'MANAGEMENT', name: 'Management', dept: null,
    permissions: [...base, 'analytics.view', 'inventory.view', 'purchase.view', 'prices.view', 'po.view', 'production.view',
      'quality.view', 'dispatch.view', 'hr.view', 'hr.salary.view', 'safety.view', 'safety.manage', 'kpi.manage', 'alerts.manage',
      'po.close', 'po.adjust.approve', 'audit.view', 'finance.view', 'inventory.adjust.approve', 'inventory.verify.approve', 'purchase.order.approve'],
  },
  {
    code: 'PRODUCTION_MANAGER', name: 'Production Manager', dept: 'PROD',
    permissions: [...base, ...pick('production'), 'po.view', 'po.adjust', 'quality.view', 'inventory.view', 'inventory.consumption.create',
      'masters.other.manage', 'safety.view', 'safety.manage', 'alerts.manage', 'import.run'],
  },
  { code: 'PRODUCTION_EMPLOYEE', name: 'Production Employee', dept: 'PROD', permissions: [...base, 'production.view', 'production.entry.create', 'po.view', 'safety.view'] },
  {
    code: 'QUALITY_MANAGER', name: 'Quality Manager', dept: 'QA',
    permissions: [...base, ...pick('quality'), 'production.view', 'po.view', 'inventory.view', 'safety.view', 'alerts.manage', 'masters.other.manage'],
  },
  { code: 'QUALITY_EMPLOYEE', name: 'Quality Employee', dept: 'QA', permissions: [...base, 'quality.view', 'quality.inspection.create', 'production.view'] },
  {
    code: 'DISPATCH_MANAGER', name: 'Dispatch Manager', dept: 'DISP',
    permissions: [...base, ...pick('dispatch'), 'po.view', 'po.manage', 'po.close', 'po.adjust', 'production.view', 'alerts.manage', 'import.run'],
  },
  { code: 'DISPATCH_EMPLOYEE', name: 'Dispatch Employee', dept: 'DISP', permissions: [...base, 'dispatch.view', 'dispatch.create', 'po.view'] },
  {
    code: 'PURCHASE_MANAGER', name: 'Purchase Manager', dept: 'PUR',
    permissions: [...base, ...pick('purchase'), 'prices.view', 'inventory.view', 'inventory.inward.create', 'masters.vendors.manage',
      'masters.materials.manage', 'alerts.manage', 'import.run'],
  },
  {
    code: 'PURCHASE_EMPLOYEE', name: 'Purchase Employee', dept: 'PUR',
    permissions: [...base, 'purchase.view', 'purchase.request.create', 'purchase.order.manage', 'prices.view', 'inventory.view', 'masters.vendors.manage'],
  },
  { code: 'HR_MANAGER', name: 'HR Manager', dept: 'HR', permissions: [...base, ...pick('hr'), 'safety.view', 'import.run'] },
  { code: 'HR_EMPLOYEE', name: 'HR Employee', dept: 'HR', permissions: [...base, 'hr.view', 'hr.manage', 'hr.attendance.manage'] },
  {
    code: 'STORE_MANAGER', name: 'Store Manager', dept: 'STORE',
    permissions: [...base, ...pick('inventory'), 'prices.view', 'purchase.view', 'purchase.request.create', 'masters.materials.manage',
      'alerts.manage', 'import.run'],
  },
  {
    code: 'STORE_EMPLOYEE', name: 'Store Employee', dept: 'STORE',
    permissions: [...base, 'inventory.view', 'inventory.inward.create', 'inventory.consumption.create', 'inventory.transfer.create',
      'inventory.verify.create', 'inventory.adjust.create', 'purchase.request.create'],
  },
  { code: 'IT_ADMIN', name: 'IT Administrator', dept: 'IT', permissions: [...base, ...pick('it'), 'admin.users', 'audit.view', 'alerts.manage'] },
];

const DEPARTMENTS = [
  { code: 'PROD', name: 'Production' },
  { code: 'QA', name: 'Quality' },
  { code: 'DISP', name: 'Dispatch' },
  { code: 'PUR', name: 'Purchase' },
  { code: 'HR', name: 'HR' },
  { code: 'STORE', name: 'Store' },
  { code: 'IT', name: 'IT' },
  { code: 'MGMT', name: 'Management' },
];

/** Which permission makes a user a recipient for each alert category. */
const ALERT_CATEGORY_PERMISSION = {
  INVENTORY: 'inventory.view',
  PO: 'po.view',
  PRODUCTION: 'production.view',
  QUALITY: 'quality.view',
  PURCHASE: 'purchase.view',
  INFRASTRUCTURE: 'it.view',
};

module.exports = { PERMISSIONS, ROLES, DEPARTMENTS, ALERT_CATEGORY_PERMISSION, ALL_PERMISSIONS: ALL };
