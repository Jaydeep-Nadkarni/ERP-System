'use strict';
/**
 * Import target definitions. Each field lists the legacy workbook headers (aliases) so the mapping
 * screen can pre-fill the mapping. Business processing lives in importService.processRow.
 */
const TARGETS = {
  materials: {
    label: 'Material master (RM MASTER)', entity: 'material', permission: 'masters.materials.manage', sheets: ['RM MASTER'], master: true,
    fields: [
      { key: 'name', label: 'Material name', type: 'string', required: true, aliases: ['ITEM', 'MATERIAL', 'MATERIAL NAME', 'NAME'] },
      { key: 'minStock', label: 'Minimum stock (MSQ)', type: 'decimal', aliases: ['MSQ', 'MINIMUM STOCK', 'MIN STOCK'] },
      { key: 'uom', label: 'Unit', type: 'unit', required: true, aliases: ['UNITS', 'UNIT', 'UOM'] },
      { key: 'urgency', label: 'Urgency', type: 'string', aliases: ['URGENCY'] },
      { key: 'category', label: 'Category', type: 'string', aliases: ['CATEGORY'] },
      { key: 'reorderTarget', label: 'Reorder target', type: 'decimal', aliases: ['REORDER', 'REORDER QTY', 'REORDER TARGET'] },
    ],
  },
  vendors: {
    label: 'Vendor list (RM MASTER → VENDOR)', entity: 'vendor', permission: 'masters.vendors.manage', sheets: ['RM MASTER'], master: true,
    fields: [
      { key: 'name', label: 'Vendor name', type: 'string', required: true, aliases: ['VENDOR', 'VENDOR NAME', 'SUPPLIER'] },
      { key: 'gstin', label: 'GSTIN', type: 'string', aliases: ['GSTIN', 'GST NO'] },
      { key: 'phone', label: 'Phone', type: 'string', aliases: ['PHONE', 'MOBILE', 'CONTACT'] },
      { key: 'city', label: 'City', type: 'string', aliases: ['CITY'] },
    ],
  },
  customers: {
    label: 'Customer master (CUSTOMER)', entity: 'customer', permission: 'masters.customers.manage', sheets: ['CUSTOMER'], master: true,
    fields: [
      { key: 'name', label: 'Customer name', type: 'string', required: true, aliases: ['CUSTOMER', 'CUSTOMER NAME', 'NAME'] },
      { key: 'gstin', label: 'GSTIN', type: 'string', aliases: ['GSTIN'] },
      { key: 'city', label: 'City', type: 'string', aliases: ['CITY'] },
    ],
  },
  items: {
    label: 'Item master (ITEM MASTER DATA)', entity: 'item', permission: 'masters.items.manage', sheets: ['ITEM MASTER DATA'], master: true,
    fields: [
      { key: 'name', label: 'Item', type: 'string', required: true, aliases: ['ITEM', 'ITEM NAME'] },
      { key: 'customer', label: 'Customer', type: 'string', aliases: ['CUSTOMER'] },
      { key: 'unitWeight', label: 'Unit weight (kg)', type: 'decimal', required: true, aliases: ['UNIT_WEIGHT', 'UNIT WEIGHT', 'UNIT WT'] },
      { key: 'qtyPerBox', label: 'Qty per box', type: 'int', aliases: ['QTY_PER_BOX', 'QTY PER BOX'] },
      { key: 'rrWeight', label: 'RR weight', type: 'decimal', aliases: ['RR_WEIGHT', 'RR WEIGHT'] },
      { key: 'uom', label: 'UOM', type: 'unit', aliases: ['UOM'] },
      { key: 'moldType', label: 'Mold type', type: 'string', aliases: ['MOLD_TYPE', 'MOULD TYPE', 'MOLD TYPE'] },
      { key: 'coreRequired', label: 'Core (Yes/No)', type: 'bool', aliases: ['CORE'] },
      { key: 'coreType', label: 'Core type', type: 'string', aliases: ['CORE_TYPE', 'CORE TYPE'] },
      { key: 'mouldingType', label: 'MM/HM', type: 'moulding', aliases: ['MM/HM', 'HM/MM'] },
      { key: 'machining', label: 'Machining', type: 'bool', aliases: ['MACHINING'] },
      { key: 'coreWeight', label: 'Core weight (kg)', type: 'decimal', aliases: ['CORE WEIGHT', 'CORE_WEIGHT'] },
    ],
  },
  employees: {
    label: 'Employee master (EMPLOYEE MASTER)', entity: 'employee', permission: 'hr.manage', sheets: ['EMPLOYEE MASTER'], master: true,
    fields: [
      { key: 'name', label: 'Employee name', type: 'string', required: true, aliases: ['EMPLOYEE NAME', 'NAME'] },
      { key: 'designation', label: 'Designation', type: 'string', aliases: ['DESIGNATION'] },
      { key: 'reportType', label: 'Report type', type: 'string', aliases: ['REPORT TYPE'] },
      { key: 'salaryRate', label: 'Salary rate', type: 'decimal', sensitive: true, aliases: ['SALARY RATE'] },
      { key: 'workingHours', label: 'Working hours', type: 'decimal', sensitive: true, aliases: ['WORKING HRS', 'WORKING HOURS'] },
      { key: 'otType', label: 'OT type', type: 'string', sensitive: true, aliases: ['OT TYPE'] },
      { key: 'otRate', label: 'OT rate', type: 'decimal', sensitive: true, aliases: ['OT RATE'] },
      { key: 'transportAllowance', label: 'Transport allowance', type: 'decimal', sensitive: true, aliases: ['TRANSPORT ALLOWANCE'] },
      { key: 'pf', label: 'PF', type: 'bool', aliases: ['PF'] },
      { key: 'esi', label: 'ESI', type: 'bool', aliases: ['ESI'] },
      { key: 'salaryType', label: 'Salary type', type: 'string', aliases: ['SALARY TYPE'] },
      { key: 'status', label: 'Status', type: 'string', aliases: ['STATUS'] },
    ],
  },
  'rm-inward': {
    label: 'Material inward (RM INWARD)', entity: 'materialInward', permission: 'inventory.inward.create', sheets: ['RM INWARD'],
    fields: [
      { key: 'billNo', label: 'Bill no.', type: 'string', aliases: ['BILL NO.', 'BILL NO', 'INVOICE NO'] },
      { key: 'date', label: 'Date', type: 'date', required: true, aliases: ['DATE'] },
      { key: 'vendor', label: 'Vendor', type: 'string', aliases: ['VENDOR'] },
      { key: 'material', label: 'Material', type: 'string', required: true, aliases: ['ITEM', 'MATERIAL'] },
      { key: 'qty', label: 'Quantity', type: 'decimal', required: true, aliases: ['QTY', 'QUANTITY'] },
      { key: 'price', label: 'Price (excluding GST)', type: 'decimal', aliases: ['PRICE (EXCLUDING GST)', 'PRICE', 'AMOUNT', 'RATE'] },
      { key: 'units', label: 'Units', type: 'unit', aliases: ['UNITS', 'UNIT'] },
      { key: 'remarks', label: 'Remarks', type: 'string', aliases: ['REMARKS'] },
    ],
    options: [
      { key: 'priceMode', label: '"PRICE (Excluding GST)" contains', type: 'select', default: 'AMOUNT', choices: [{ value: 'AMOUNT', label: 'Line amount (rate = price ÷ qty)' }, { value: 'RATE', label: 'Unit rate' }] },
      { key: 'remarksStockAsOpening', label: 'Treat REMARKS = "stock" rows as opening balance', type: 'bool', default: true },
      { key: 'remarksAdjAsAdjustment', label: 'Treat REMARKS = "adj" rows as stock adjustment', type: 'bool', default: true },
    ],
  },
  'rm-used': {
    label: 'Material consumption (RM USED)', entity: 'materialConsumption', permission: 'inventory.consumption.create', sheets: ['RM USED'],
    fields: [
      { key: 'material', label: 'Material', type: 'string', required: true, aliases: ['ITEM', 'MATERIAL'] },
      { key: 'date', label: 'Date', type: 'date', required: true, aliases: ['DATE'] },
      { key: 'heatNo', label: 'Heat number', type: 'string', aliases: ['HEAT NUMBER', 'HEAT NO', 'HEAT'] },
      { key: 'qty', label: 'Quantity', type: 'decimal', required: true, aliases: ['QTY', 'QUANTITY'] },
      { key: 'units', label: 'Units', type: 'unit', aliases: ['UNITS', 'UNIT'] },
    ],
    options: [
      { key: 'skipZeroQty', label: 'Skip rows with quantity 0', type: 'bool', default: true },
      { key: 'fixHeatCodes', label: 'Correct heat month letter when it does not match the date (e.g. 24I26 entered in October → 24J26)', type: 'bool', default: true },
    ],
  },
  'opening-stock': {
    label: 'Opening physical stock (RM STOCK New)', entity: 'inventoryTransaction', permission: 'inventory.adjust.approve', sheets: ['RM STOCK New'],
    fields: [
      { key: 'material', label: 'Material', type: 'string', required: true, aliases: ['MATERIAL', 'ITEM'] },
      { key: 'qty', label: 'Physical stock', type: 'decimal', required: true, aliases: ['PHYSICAL STOCK', 'PHYSICAL STOCK 30-09-2026', 'OPENING STOCK'] },
      { key: 'minStock', label: 'Minimum stock', type: 'decimal', aliases: ['MINIMUM STOCK', 'MIN STOCK'] },
    ],
    options: [
      { key: 'openingDate', label: 'Opening stock date (physical count date)', type: 'date', required: true },
      { key: 'updateMinStock', label: 'Update material minimum stock from this sheet (overwrites master)', type: 'bool', default: false },
    ],
  },
  'customer-pos': {
    label: 'Customer purchase orders (po2)', entity: 'customerPO', permission: 'po.manage', sheets: ['po2'],
    fields: [
      { key: 'poNumber', label: 'PO number', type: 'string', aliases: ['PO_NUMBER', 'PO NUMBER', 'PO NO'] },
      { key: 'item', label: 'Item', type: 'string', required: true, aliases: ['ITEM'] },
      { key: 'status', label: 'Status', type: 'string', aliases: ['STATUS'] },
      { key: 'customer', label: 'Customer', type: 'string', aliases: ['CUSTOMER'] },
      { key: 'poDate', label: 'PO date', type: 'date', required: true, aliases: ['PO_DATE', 'PO DATE'] },
      { key: 'committedDate', label: 'Committed date', type: 'date', aliases: ['COMMITED_DATE', 'COMMITTED_DATE', 'COMMITTED DATE'] },
      { key: 'poPrice', label: 'PO price', type: 'decimal', aliases: ['PO_PRICE', 'PO PRICE', 'RATE'] },
      { key: 'orderQty', label: 'Order qty', type: 'decimal', required: true, aliases: ['ORDER_QTY', 'ORDER QTY', 'QTY'] },
    ],
    options: [
      { key: 'closedAsClosed', label: 'Import STATUS = CLOSED lines as closed POs', type: 'bool', default: true },
      { key: 'unrefPrefix', label: 'Prefix for lines without a PO number', type: 'string', default: 'UNREF' },
      { key: 'skipNoPoNumber', label: 'Skip lines without a PO number (listed in the report instead)', type: 'bool', default: false },
    ],
  },
  'production-plan': {
    label: 'Monthly production plan (AMS)', entity: 'productionPlan', permission: 'production.plan.manage', sheets: ['AMS', 'AMS SEPT'],
    fields: [
      { key: 'item', label: 'Item', type: 'string', required: true, aliases: ['ITEM'] },
      { key: 'customer', label: 'Customer', type: 'string', aliases: ['CUSTOMER'] },
      { key: 'qty', label: 'Planned qty', type: 'decimal', required: true, aliases: ['QTY'] },
      { key: 'unitWeight', label: 'Unit weight', type: 'decimal', aliases: ['UNIT WT', 'UNIT WEIGHT'] },
      { key: 'priority', label: 'Priority', type: 'string', aliases: ['PRIORITY'] },
      { key: 'mouldingType', label: 'MM/HM', type: 'moulding', aliases: ['MM/HM', 'HM/MM'] },
    ],
    options: [
      { key: 'month', label: 'Plan month (YYYY-MM)', type: 'month', required: true },
      { key: 'planName', label: 'Plan name', type: 'string', default: '' },
    ],
  },
  'production-history': {
    label: 'Production register (PRODUCTION)', entity: 'productionEntry', permission: 'production.entry.approve', sheets: ['PRODUCTION'],
    fields: [
      { key: 'date', label: 'Date', type: 'date', required: true, aliases: ['DATE'] },
      { key: 'item', label: 'Item', type: 'string', required: true, aliases: ['ITEM'] },
      { key: 'heatNo', label: 'Heat number', type: 'string', aliases: ['HEAT NUMBER', 'HEAT NO', 'HEAT'] },
      { key: 'poNumber', label: 'PO number', type: 'string', aliases: ['PO NUMBER', 'PO_NUMBER', 'PO NO'] },
      { key: 'boxesPoured', label: 'Boxes poured (QTY POURED)', type: 'decimal', required: true, aliases: ['QTY POURED'] },
      { key: 'boxQty', label: 'Castings per box', type: 'decimal', aliases: ['BOX QUANTITY', 'BOX QTY'] },
      { key: 'castings', label: 'No. of castings', type: 'decimal', aliases: ['NO. OF CASTING', 'NO OF CASTING', 'NO. OF CASTINGS'] },
      { key: 'inHouseRej', label: 'In-house rejection', type: 'decimal', aliases: ['IN HOUSE REJ', 'INHOUSE REJ'] },
      { key: 'customerRej', label: 'Customer-end rejection', type: 'decimal', aliases: ['CUSTOMER END REJ'] },
      { key: 'vendorRej', label: 'Vendor rejection', type: 'decimal', aliases: ['VENDOR REJECTION'] },
      { key: 'customer', label: 'Customer', type: 'string', aliases: ['CUSTOMER'] },
      { key: 'unitWeight', label: 'Unit weight', type: 'decimal', aliases: ['UNIT_WEIGHT', 'UNIT WEIGHT'] },
      { key: 'mouldingType', label: 'MM/HM', type: 'moulding', aliases: ['MM/HM', 'HM/MM'] },
    ],
    options: [
      { key: 'fixHeatCodes', label: 'Correct heat month letter when it does not match the date (e.g. 24I26 entered in October → 24J26)', type: 'bool', default: true },
    ],
  },
  'dispatch-history': {
    label: 'Dispatch register (DISPATCH)', entity: 'dispatch', permission: 'dispatch.create', sheets: ['DISPATCH'],
    fields: [
      { key: 'item', label: 'Item', type: 'string', required: true, aliases: ['ITEM'] },
      { key: 'date', label: 'Date', type: 'date', required: true, aliases: ['DATE'] },
      { key: 'poNumber', label: 'PO number', type: 'string', aliases: ['PO_NUMBER', 'PO NUMBER'] },
      { key: 'billNo', label: 'Bill / invoice no.', type: 'string', aliases: ['BILL_NO', 'BILL NO', 'INVOICE NO'] },
      { key: 'qty', label: 'Quantity dispatched', type: 'decimal', required: true, aliases: ['QUANTITY_DISPATCHED', 'QTY'] },
      { key: 'customer', label: 'Customer', type: 'string', required: true, aliases: ['CUSTOMER'] },
      { key: 'unitWeight', label: 'Unit weight (kg)', type: 'decimal', aliases: ['UNIT_WEIGHT_(KG)', 'UNIT WEIGHT'] },
      { key: 'value', label: 'Line value (PRICE)', type: 'decimal', aliases: ['PRICE', 'VALUE', 'AMOUNT'] },
    ],
    options: [],
  },
  'rejection-details': {
    label: 'Rejection register with defects (REJECTION)', entity: 'rejectionRecord', permission: 'quality.inspection.create', sheets: ['REJECTION'],
    fields: [
      { key: 'date', label: 'Date', type: 'date', required: true, aliases: ['DATE'] },
      { key: 'heatNo', label: 'Heat number', type: 'string', aliases: ['HEAT NUMBER', 'HEAT NO'] },
      { key: 'moulder', label: 'Moulder', type: 'string', aliases: ['MOULDER'] },
      { key: 'item', label: 'Item', type: 'string', required: true, aliases: ['ITEM NAME', 'ITEM'] },
      { key: 'grade', label: 'Grade', type: 'string', aliases: ['GRADE'] },
      { key: 'type', label: 'Rejection type', type: 'string', aliases: ['REJECTION TYPE'] },
      { key: 'qty', label: 'Rejected qty', type: 'decimal', required: true, aliases: ['TOTAL REJECTION QTY', 'QTY'] },
      { key: 'unitWeight', label: 'Weight per pc', type: 'decimal', aliases: ['WEIGHT PER PC'] },
      { key: 'defect', label: 'Defect', type: 'string', aliases: ['DEFECTS', 'DEFECT'] },
      { key: 'rootCause', label: 'Root cause', type: 'string', aliases: ['ROOT CAUSE'] },
      { key: 'prevention', label: 'Prevention', type: 'string', aliases: ['PREVENTION'] },
      { key: 'remarks', label: 'Remarks', type: 'string', aliases: ['REMARKS'] },
    ],
    options: [
      { key: 'fixHeatCodes', label: 'Correct heat month letter when it does not match the date', type: 'bool', default: true },
    ],
  },

};
const COMMON_OPTIONS = [
  { key: 'createMissingMasters', label: 'Create missing materials / vendors / customers referenced by name', type: 'bool', default: false },
];

module.exports = { TARGETS, COMMON_OPTIONS };
