'use strict';
/**
 * Repeatable DEVELOPMENT / DEMO seed.
 * ─────────────────────────────────────────────────────────────────────────────
 * • Wipes every ERP table and recreates fictional demo data (customers, vendors, items, employees …
 *   are invented — none come from the confidential workbook).
 * • Transactions are created through the real services, so stock ledger, FG ledger, PO progress,
 *   price history and audit trail are consistent exactly as in production use.
 * • Deterministic (seeded PRNG) — running it twice gives the same data.
 * Usage:  npm run db:seed            (refuses to run when NODE_ENV=production unless --force)
 */
process.env.ERP_SILENT_ALERTS = 'true';
process.env.DISABLE_JOBS = 'true';
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'warn';

const env = require('../src/config/env');
const { prisma, Prisma } = require('../src/config/prisma');
const { PERMISSIONS, ROLES, DEPARTMENTS, ALL_PERMISSIONS } = require('../src/config/permissions');
const { DEFAULT_SETTINGS } = require('../src/services/settingsService');
const { hashPassword } = require('../src/services/authService');
const inventory = require('../src/services/inventoryService');
const po = require('../src/services/poService');
const dispatch = require('../src/services/dispatchService');
const production = require('../src/services/productionService');
const purchase = require('../src/services/purchaseService');
const { nameKey } = require('../src/utils/normalize');
const { dayjs } = require('../src/utils/dates');

if (env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('Refusing to wipe and seed a production database. Use --force if you really mean it.');
  process.exit(1);
}

// ───── deterministic random ─────
let seed = 20261128;
const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + rand() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const round = (v, dp = 2) => Math.round(v * 10 ** dp) / 10 ** dp;
const D0 = (s) => new Date(`${s}T00:00:00.000Z`);
const ymd = (d) => dayjs.utc(d).format('YYYY-MM-DD');

const TODAY = dayjs.utc(dayjs().format('YYYY-MM-DD'));
const START = TODAY.subtract(7, 'month').startOf('month');

async function wipe() {
  const tables = await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

async function main() {
  const t0 = Date.now();
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!demoPassword || /CHANGE_ME/.test(demoPassword)) throw new Error('Set SEED_DEMO_PASSWORD in .env before seeding');
  console.log('Seeding DEMO data (fictional) …');
  await wipe();

  // ───── security, departments, settings ─────
  await prisma.permission.createMany({ data: Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description, module: key.split('.')[0] })) });
  const perms = new Map((await prisma.permission.findMany()).map((p) => [p.key, p.id]));
  const depts = {};
  for (const d of DEPARTMENTS) depts[d.code] = await prisma.department.create({ data: d });
  const roles = {};
  for (const r of ROLES) {
    roles[r.code] = await prisma.role.create({ data: { code: r.code, name: r.name, isSystem: true, permissions: { create: [...new Set(r.permissions)].map((k) => ({ permissionId: perms.get(k) })) } } });
  }
  for (const [key, def] of Object.entries(DEFAULT_SETTINGS)) {
    await prisma.systemSetting.create({ data: { key, value: def.value === null ? Prisma.JsonNull : def.value, description: def.description } });
  }
  await prisma.systemSetting.update({ where: { key: 'system.demoData' }, data: { value: true } });
  await prisma.systemSetting.update({ where: { key: 'quality.rejectionCostPerKg' }, data: { value: 85 } });

  const hash = await hashPassword(demoPassword);
  const userDefs = [
    ['admin', 'System Administrator', 'SUPER_ADMIN', 'IT'], ['management', 'Plant Head (Demo)', 'MANAGEMENT', 'MGMT'],
    ['prod.manager', 'Production Manager (Demo)', 'PRODUCTION_MANAGER', 'PROD'], ['prod.user', 'Production Supervisor (Demo)', 'PRODUCTION_EMPLOYEE', 'PROD'],
    ['qa.manager', 'Quality Manager (Demo)', 'QUALITY_MANAGER', 'QA'], ['qa.user', 'Quality Inspector (Demo)', 'QUALITY_EMPLOYEE', 'QA'],
    ['dispatch.manager', 'Dispatch Manager (Demo)', 'DISPATCH_MANAGER', 'DISP'], ['dispatch.user', 'Dispatch Clerk (Demo)', 'DISPATCH_EMPLOYEE', 'DISP'],
    ['purchase.manager', 'Purchase Manager (Demo)', 'PURCHASE_MANAGER', 'PUR'], ['purchase.user', 'Purchase Executive (Demo)', 'PURCHASE_EMPLOYEE', 'PUR'],
    ['hr.manager', 'HR Manager (Demo)', 'HR_MANAGER', 'HR'], ['hr.user', 'HR Executive (Demo)', 'HR_EMPLOYEE', 'HR'],
    ['store.manager', 'Store Manager (Demo)', 'STORE_MANAGER', 'STORE'], ['store.user', 'Storekeeper (Demo)', 'STORE_EMPLOYEE', 'STORE'],
    ['it.admin', 'IT Administrator (Demo)', 'IT_ADMIN', 'IT'],
  ];
  const users = {};
  for (const [username, fullName, role, dept] of userDefs) {
    users[username] = await prisma.user.create({ data: { username, fullName, roleId: roles[role].id, departmentId: depts[dept].id, passwordHash: hash } });
  }
  const ctx = { user: { id: users.admin.id, fullName: users.admin.fullName, roleCode: 'SUPER_ADMIN', permissions: new Set(ALL_PERMISSIONS) }, ip: 'seed' };
  const storeCtx = { user: { id: users['store.user'].id, fullName: users['store.user'].fullName, roleCode: 'STORE_EMPLOYEE', permissions: new Set(ALL_PERMISSIONS) }, ip: 'seed' };
  const prodCtx = { user: { id: users['prod.user'].id, fullName: users['prod.user'].fullName, roleCode: 'PRODUCTION_EMPLOYEE', permissions: new Set(ALL_PERMISSIONS) }, ip: 'seed' };
  const qaCtx = { user: { id: users['qa.user'].id, fullName: users['qa.user'].fullName, roleCode: 'QUALITY_EMPLOYEE', permissions: new Set(ALL_PERMISSIONS) }, ip: 'seed' };
  const dispCtx = { user: { id: users['dispatch.user'].id, fullName: users['dispatch.user'].fullName, roleCode: 'DISPATCH_EMPLOYEE', permissions: new Set(ALL_PERMISSIONS) }, ip: 'seed' };

  // ───── masters ─────
  const uoms = {};
  for (const [code, name, aliases] of [['KG', 'Kilogram', ['KGS', 'kg', 'Kgs']], ['NOS', 'Numbers', ['Nos', 'nos', 'PCS']], ['PAIR', 'Pair', ['Pair']], ['LTR', 'Litre', ['ltr']], ['MT', 'Metric tonne', ['TON']]]) {
    uoms[code] = await prisma.unitOfMeasure.create({ data: { code, name, aliases } });
  }
  const mainStore = await prisma.stockLocation.create({ data: { code: 'MAIN', name: 'Main Store', isDefault: true } });
  await prisma.stockLocation.create({ data: { code: 'MELT', name: 'Melting Shop Bay' } });
  await prisma.stockLocation.create({ data: { code: 'CORE', name: 'Core Shop' } });

  let seq = 0;
  const code = (p) => `${p}-${String(++seq).padStart(4, '0')}`;

  const vendorNames = ['Sahyadri Ferro Traders (Demo)', 'Konkan Metal Suppliers (Demo)', 'Deccan Pig Iron Co. (Demo)', 'Western Scrap Merchants (Demo)', 'Godavari Alloys & Chemicals (Demo)', 'Malwa Foundry Consumables (Demo)', 'Narmada Minerals (Demo)', 'Tapti Industrial Gases (Demo)'];
  const vendors = [];
  for (const [i, name] of vendorNames.entries()) {
    vendors.push(await prisma.vendor.create({ data: { code: `VEN-${String(i + 1).padStart(4, '0')}`, name, nameKey: nameKey(name), city: pick(['Kolhapur', 'Belagavi', 'Pune', 'Sangli', 'Satara']), paymentTermsDays: pick([15, 30, 45]), rating: int(3, 5), phone: `+91 90000 0${String(1000 + i)}` } }));
  }
  await prisma.$executeRaw`INSERT INTO document_sequences (key, value) VALUES ('CODE-VEN', ${vendors.length})`;

  // material: [name, uom, min, reorder, base rate, monthly drift %, vendors idx, category, gst, perHeat]
  const MATS = [
    ['PIG IRON', 'KG', 5000, 14000, 42, 1.4, [2, 0], 'RAW_MATERIAL', 18, [550, 750]],
    ['MS SCRAP', 'KG', 2000, 9000, 34, 0.8, [3, 1], 'RAW_MATERIAL', 18, [250, 400]],
    ['CI SCRAP', 'KG', 6000, 18000, 31, 0.6, [3, 1], 'RAW_MATERIAL', 18, [900, 1300]],
    ['RR', 'KG', null, null, null, 0, [], 'RETURNS', null, [250, 380]],
    ['CARBON', 'KG', 100, 400, 55, -0.3, [4], 'ADDITIVE', 18, [8, 14]],
    ['SILICON', 'KG', 50, 300, 118, 1.0, [4, 0], 'ADDITIVE', 18, [10, 16]],
    ['MANGANESE', 'KG', 50, 250, 96, 0.5, [4], 'ADDITIVE', 18, [6, 10]],
    ['INOCULANT', 'KG', 25, 120, 182, 0.9, [4, 5], 'ADDITIVE', 18, [2.5, 4.5]],
    ['CHROMIUM', 'KG', 20, 80, 148, 1.2, [4], 'ADDITIVE', 18, [0, 3]],
    ['BENTONITE', 'KG', 4000, 10000, 9.2, 0.2, [6], 'MOULDING', 5, null],
    ['SILICA SAND', 'KG', 10000, 30000, 2.6, 0.1, [6], 'MOULDING', 5, null],
    ['NO BAKE RESIN', 'KG', 200, 800, 162, 0.7, [5], 'CORE_MAKING', 18, null],
    ['CO2 GAS CYLINDER', 'NOS', 10, 30, 920, 0.4, [7], 'CONSUMABLE', 18, null],
    ['TEMPERATURE STICK', 'NOS', 100, 400, 46, 0.2, [5], 'CONSUMABLE', 18, [2, 3]],
    ['CARBON CUP', 'NOS', 100, 400, 36, 0.2, [5], 'CONSUMABLE', 18, [1, 2]],
    ['SAFETY GLOVES', 'PAIR', 50, 200, 85, 0.1, [5], 'CONSUMABLE', 12, null],
  ];
  const materials = {};
  for (const [i, m] of MATS.entries()) {
    const [name, uom, min, reorder, , , vIdx, category, gst] = m;
    materials[name] = await prisma.material.create({ data: { code: `MAT-${String(i + 1).padStart(4, '0')}`, name, nameKey: nameKey(name), category, uomId: uoms[uom].id, minStock: min, reorderTarget: reorder, gstPct: gst, urgency: min && min >= 2000 ? 'CRITICAL' : null, defaultVendorId: vIdx.length ? vendors[vIdx[0]].id : null } });
  }
  await prisma.$executeRaw`INSERT INTO document_sequences (key, value) VALUES ('CODE-MAT', ${MATS.length})`;

  const custNames = ['Kaveri Pumps Ltd (Demo)', 'Sindhu Valve Works (Demo)', 'Bhima Gear Industries (Demo)', 'Krishna Agro Equipment (Demo)', 'Pravara Compressors (Demo)', 'Indrayani Flow Controls (Demo)'];
  const customers = [];
  for (const [i, name] of custNames.entries()) {
    customers.push(await prisma.customer.create({ data: { code: `CUS-${String(i + 1).padStart(4, '0')}`, name, nameKey: nameKey(name), city: pick(['Kolhapur', 'Pune', 'Nashik', 'Satara', 'Aurangabad']), state: 'Maharashtra', contactPerson: `Purchase Desk ${i + 1}` } }));
  }
  await prisma.$executeRaw`INSERT INTO document_sequences (key, value) VALUES ('CODE-CUS', ${customers.length})`;

  // items: [name, custIdx, unitWt, qtyPerBox, rr, mold, core, coreType, hm/mm, coreWt]
  const ITEMS = [
    ['DM-PH-1101 Pump Housing', 0, 46.5, 1, 6.2, 'CO2', true, 'No bake', 'HM', 4.8], ['DM-PH-1102 Pump Housing', 0, 38.2, 1, 5.1, 'CO2', true, 'No bake', 'HM', 3.9],
    ['DM-IMP-1201 Impeller', 0, 9.8, 4, 1.6, 'Green sand', true, 'Shell', 'MM', 1.1], ['DM-BRG-1301 Bearing Housing', 0, 21.4, 2, 2.9, 'Green sand', false, null, 'HM', null],
    ['DM-VB-2101 Valve Body DN25', 1, 3.5, 6, 0.9, 'Green sand', false, null, 'MM', null], ['DM-VB-2102 Valve Body DN50', 1, 7.2, 4, 1.2, 'Green sand', true, 'No bake', 'MM', 0.8],
    ['DM-VB-2103 Valve Bonnet', 1, 4.1, 6, 0.8, 'Green sand', false, null, 'MM', null], ['DM-GC-3101 Gear Casing', 2, 64.0, 1, 8.5, 'CO2', true, 'No bake', 'HM', 6.5],
    ['DM-GC-3102 Gear Cover', 2, 12.6, 2, 2.1, 'Green sand', false, null, 'MM', null], ['DM-AP-3103 Adapter Plate', 2, 17.0, 2, 2.4, 'Green sand', false, null, 'MM', null],
    ['DM-FR-4101 Frame Bracket', 3, 28.3, 1, 3.6, 'Green sand', false, null, 'HM', null], ['DM-HB-4102 Hub', 3, 6.4, 8, 1.1, 'Green sand', false, null, 'MM', null],
    ['DM-CB-5101 Compressor Body', 4, 83.1, 1, 9.5, 'CO2', true, 'No bake', 'HM', 9.5], ['DM-CY-5102 Cylinder Head', 4, 45.6, 1, 5.9, 'Shell', true, 'Shell', 'HM', 3.2],
    ['DM-MP-5103 Matchplate Casting', 4, 206.0, 1, 12.0, 'CO2', false, null, 'HM', null], ['DM-FC-6101 Flow Cover', 5, 2.2, 16, 0.6, 'Shell', false, null, 'MM', null],
    ['DM-FC-6102 Flow Body', 5, 5.6, 8, 1.0, 'Shell', true, 'Shell', 'MM', 0.6], ['DM-IN-6103 Insert', 5, 1.4, 16, 0.4, 'Green sand', false, null, 'MM', null],
  ];
  const items = [];
  for (const [i, it] of ITEMS.entries()) {
    const [name, c, uw, qpb, rr, mold, core, coreType, hm, cw] = it;
    const item = await prisma.item.create({ data: { code: `ITM-${String(i + 1).padStart(4, '0')}`, name, nameKey: nameKey(name), customerId: customers[c].id, unitWeight: uw, qtyPerBox: qpb, rrWeight: rr, uomId: uoms.KG.id, moldType: mold, coreRequired: core, coreType, mouldingType: hm, machining: rand() < 0.3 } });
    if (cw) await prisma.itemCoreWeight.create({ data: { itemId: item.id, coreName: 'Main core', coreType, coreWeight: cw, coresPerCasting: 1 } });
    if (cw && rand() < 0.4) await prisma.itemCoreWeight.create({ data: { itemId: item.id, coreName: 'Side core', coreType, coreWeight: round(cw * 0.25, 2), coresPerCasting: 2 } });
    items.push(item);
  }
  await prisma.$executeRaw`INSERT INTO document_sequences (key, value) VALUES ('CODE-ITM', ${ITEMS.length})`;

  const DEFECTS = [['BLH', 'Blow holes', 'Gas'], ['SHR', 'Shrinkage', 'Shrinkage'], ['SND', 'Sand inclusion', 'Inclusion'], ['CLD', 'Cold shut', 'Pouring'], ['MSR', 'Misrun', 'Pouring'], ['CRK', 'Crack', 'Metallurgical'], ['SLG', 'Slag inclusion', 'Inclusion'], ['MSH', 'Mould shift', 'Moulding'], ['DIM', 'Dimensional deviation', 'Dimensional'], ['CBR', 'Core breakage', 'Core']];
  const defects = [];
  for (const [c, n, cat] of DEFECTS) defects.push(await prisma.defect.create({ data: { code: c, name: n, category: cat } }));
  const defectWeights = [0.24, 0.18, 0.17, 0.08, 0.07, 0.04, 0.08, 0.06, 0.05, 0.03];
  const pickDefect = () => { let r = rand(); for (let i = 0; i < defects.length; i++) { r -= defectWeights[i]; if (r <= 0) return defects[i]; } return defects[0]; };
  const ROOT = { BLH: 'Low sand permeability / moisture high', SHR: 'Insufficient feeding — riser size', SND: 'Loose sand at parting line', CLD: 'Low pouring temperature', MSR: 'Slow pouring rate', CRK: 'Early knock-out', SLG: 'Poor slag removal', MSH: 'Worn pattern dowels', DIM: 'Pattern wear', CBR: 'Weak core strength' };

  const furnace1 = await prisma.machine.create({ data: { code: 'IF-01', name: 'Induction Furnace 1 (500 kg)', type: 'FURNACE', departmentId: depts.PROD.id, capacityKgPerDay: 2500 } });
  const furnace2 = await prisma.machine.create({ data: { code: 'IF-02', name: 'Induction Furnace 2 (500 kg)', type: 'FURNACE', departmentId: depts.PROD.id, capacityKgPerDay: 2500 } });
  await prisma.machine.create({ data: { code: 'MML-01', name: 'Machine Moulding Line', type: 'MOULDING', departmentId: depts.PROD.id } });
  await prisma.machine.create({ data: { code: 'SB-01', name: 'Shot Blasting Machine', type: 'FETTLING', departmentId: depts.PROD.id } });
  await prisma.$executeRaw`INSERT INTO document_sequences (key, value) VALUES ('CODE-MCH', 4), ('CODE-DEF', ${DEFECTS.length})`;

  // employees (fictional)
  const first = ['Aarav', 'Vihaan', 'Sai', 'Arjun', 'Rohan', 'Kiran', 'Ganesh', 'Suresh', 'Mahesh', 'Prakash', 'Nitin', 'Vijay', 'Sunita', 'Kavita', 'Rekha', 'Anil', 'Dattatray', 'Sachin', 'Ravi', 'Amol', 'Santosh', 'Pooja', 'Meena', 'Rahul'];
  const last = ['Demo-Patil', 'Demo-Jadhav', 'Demo-Pawar', 'Demo-Kulkarni', 'Demo-Shinde', 'Demo-More', 'Demo-Gaikwad', 'Demo-Chavan'];
  const desig = [['Helper', 'daily wage', 'WEEKLY', 'PER_DAY', [380, 480]], ['Sand mixing', 'daily wage', 'WEEKLY', 'PER_DAY', [400, 460]], ['Molder', 'contract', 'WEEKLY', 'PER_KG', [2.5, 3.2]], ['Machine Molder', 'contract MM', 'WEEKLY', 'PER_KG', [2.2, 2.8]], ['Core man', 'daily wage', 'WEEKLY', 'PER_DAY', [450, 520]], ['Furnace operator', 'daily wage', 'MONTHLY', 'PER_DAY', [600, 750]], ['Fettler', 'daily wage', 'WEEKLY', 'PER_DAY', [400, 480]]];
  const employees = [];
  for (let i = 0; i < 30; i++) {
    const d = desig[i % desig.length];
    const resigned = i >= 26;
    const e = await prisma.employee.create({ data: {
      employeeCode: `EMP-${String(i + 1).padStart(4, '0')}`, name: `${first[i % first.length]} ${last[i % last.length]}`, nameKey: nameKey(`${first[i % first.length]} ${last[i % last.length]}`),
      designation: d[0], departmentId: depts.PROD.id, reportType: d[1], salaryType: d[2], status: resigned ? 'RESIGNED' : 'ACTIVE',
      joiningDate: TODAY.subtract(int(60, 1400), 'day').toDate(), leavingDate: resigned ? TODAY.subtract(int(10, 120), 'day').toDate() : null,
      pfApplicable: rand() < 0.35, esiApplicable: rand() < 0.5,
    } });
    await prisma.salaryStructure.create({ data: { employeeId: e.id, effectiveFrom: D0(`${TODAY.year() - (TODAY.month() < 3 ? 1 : 0)}-04-01`), salaryRate: round(between(...d[4]), 2), rateUnit: d[3], workingHours: d[3] === 'PER_DAY' ? 8 : null, otType: d[3] === 'PER_DAY' ? pick(['fixed', 'per hour']) : 'fixed', otRate: d[3] === 'PER_DAY' ? int(40, 60) : 0, transportAllowance: 0 } });
    employees.push(e);
  }
  await prisma.$executeRaw`INSERT INTO document_sequences (key, value) VALUES ('CODE-EMP', 30)`;

  // ───── targets ─────
  for (let m = START; !m.isAfter(TODAY, 'month'); m = m.add(1, 'month')) {
    await prisma.productionTarget.create({ data: { periodType: 'MONTH', periodStart: m.toDate(), targetWeight: 75000, remarks: 'Demo monthly target' } });
  }

  // ───── simulation ─────
  const stock = Object.fromEntries(MATS.map((m) => [m[0], 0]));
  const openingDate = START.subtract(1, 'day').toDate();
  for (const m of MATS) {
    const [name, , min, reorder] = m;
    const qty = name === 'RR' ? 1200 : reorder ? Math.round(reorder * between(0.6, 0.9)) : 100;
    await inventory.recordOpening(storeCtx, { materialId: materials[name].id, date: openingDate, qty, remarks: 'Demo opening physical stock' });
    stock[name] = qty;
  }
  const rate = (m, day) => { const months = day.diff(START, 'day') / 30; return round(m[4] * (1 + (m[5] / 100) * months + Math.sin(months * 1.7) * 0.015 + between(-0.02, 0.02)), 2); };
  const vendorPremium = vendors.map(() => between(-0.03, 0.04));
  const pendingPurchase = new Set();

  // customer POs: spread across the period
  const poRecords = [];
  let poSeq = 0;
  const createDemoPO = async (poDate, customerIdx, linesSpec) => {
    poSeq += 1;
    const c = customers[customerIdx];
    const custItems = items.filter((i) => i.customerId === c.id);
    const lines = linesSpec || Array.from({ length: int(1, Math.min(3, custItems.length)) }, (_, k) => custItems[(poSeq + k) % custItems.length])
      .filter((v, i, a) => a.indexOf(v) === i)
      .map((it) => ({ itemId: it.id, orderQty: Number(it.unitWeight) > 60 ? int(10, 40) : Number(it.unitWeight) > 15 ? int(40, 150) : int(150, 800), poPrice: round(Number(it.unitWeight) * between(118, 165), 2), committedDate: dayjs.utc(poDate).add(pick([15, 15, 15, 20, 25, 30]), 'day').toDate() }));
    const p = await po.createPO(ctx, { poNumber: `DEMO/PO/${String(poSeq).padStart(3, '0')}/${dayjs.utc(poDate).month() >= 3 ? `${dayjs.utc(poDate).year() % 100}-${(dayjs.utc(poDate).year() + 1) % 100}` : `${(dayjs.utc(poDate).year() - 1) % 100}-${dayjs.utc(poDate).year() % 100}`}`, customerId: c.id, poDate, lines, remarks: 'Demo order' });
    poRecords.push(p);
    return p;
  };

  // The partial-closure example from the requirements: 1,000 units, dispatched 200 + 300 + 250 + 250
  const example = await createDemoPO(START.add(20, 'day').toDate(), 5, [{ itemId: items[17].id, orderQty: 1000, poPrice: 210, committedDate: START.add(75, 'day').toDate() }]);
  const exampleLineId = example.lines[0].id;
  const exampleBatches = [[30, 200], [45, 300], [62, 250], [80, 250]];

  let heatCounter = 0;
  for (let day = START; !day.isAfter(TODAY); day = day.add(1, 'day')) {
    const date = day.toDate();
    const dow = day.day();
    // new POs: ~2 per week
    const poRate = day.isAfter(TODAY.subtract(24, 'day')) ? 0.75 : 0.24;
    if (rand() < poRate && !day.isAfter(TODAY.subtract(1, 'day'))) await createDemoPO(date, int(0, customers.length - 1));
    if (dow === 0) continue; // Sunday holiday

    // purchases: replenish below 1.3 × min (stop for a few materials in the last 12 days → low-stock alerts)
    for (const m of MATS) {
      const [name, uom, min, reorder, , , vIdx] = m;
      if (!min || !vIdx.length) continue;
      const late = day.isAfter(TODAY.subtract(12, 'day'));
      if (late && ['SILICON', 'INOCULANT', 'CO2 GAS CYLINDER', 'BENTONITE'].includes(name)) continue;
      if (stock[name] < min * 1.3 && !pendingPurchase.has(name)) {
        const v = vendors[pick(vIdx)];
        const qty = Math.max(0, Math.round((reorder - stock[name]) * between(0.95, 1.1) / (uom === 'KG' ? 10 : 1)) * (uom === 'KG' ? 10 : 1));
        if (!qty) continue;
        const r = round(rate(m, day) * (1 + vendorPremium[vendors.indexOf(v)]), 2);
        await inventory.recordInward(storeCtx, { inwardDate: date, billNo: `INV-${day.format('YYMMDD')}-${int(100, 999)}`, vendorId: v.id, materialId: materials[name].id, qty, unitRate: r, freight: rand() < 0.4 ? int(500, 3000) : null, qcStatus: rand() < 0.04 ? 'PARTIAL' : 'ACCEPTED', paymentStatus: day.isBefore(TODAY.subtract(40, 'day')) ? 'PAID' : pick(['UNPAID', 'PARTIAL', 'PAID']), vehicleNo: `MH09 ${pick(['AB', 'CD', 'EF'])} ${int(1000, 9999)}` });
        stock[name] += qty;
      }
    }

    // melting: 1–2 heats, charge mix consumption (legacy RM USED layout)
    const heats = dow === 6 ? 1 : int(1, 2);
    let liquid = 0;
    for (let h = 0; h < heats; h++) {
      heatCounter += 1;
      const heatNo = `H${day.format('YYMMDD')}-${h + 1}`;
      const lines = [];
      let chargeKg = 0;
      for (const m of MATS) {
        const [name, uom, , , , , , , , perHeat] = m;
        if (!perHeat) continue;
        let q = round(between(perHeat[0], perHeat[1]), uom === 'KG' ? 1 : 0);
        if (name === 'RR') q = Math.min(q, Math.max(0, stock.RR - 50));
        if (q <= 0) continue;
        lines.push({ materialId: materials[name].id, qty: q });
        stock[name] -= q;
        if (uom === 'KG' && ['RAW_MATERIAL', 'RETURNS', 'ADDITIVE'].includes(m[7])) chargeKg += q;
      }
      await inventory.recordHeatConsumption(storeCtx, { consumptionDate: date, heatNo, lines });
      await prisma.heat.update({ where: { heatNo }, data: { furnaceId: h === 0 ? furnace1.id : furnace2.id, liquidMetalKg: round(chargeKg * 0.96, 1), tapTemperature: int(1450, 1520), grade: pick(['FG 220', 'FG 260', 'SG 500/7']) } });
      liquid += chargeKg * 0.96;
      // moulding consumables (weekly-ish)
      if (rand() < 0.35) {
        for (const [name, q] of [['BENTONITE', int(300, 600)], ['SILICA SAND', int(1200, 2500)], ['NO BAKE RESIN', int(15, 40)], ['CO2 GAS CYLINDER', int(1, 2)], ['SAFETY GLOVES', int(4, 10)]]) {
          await inventory.recordConsumption(storeCtx, { consumptionDate: date, materialId: materials[name].id, qty: q, purpose: 'Moulding / shop consumables' });
          stock[name] -= q;
        }
      }
      // production against open PO lines (yield ~ 58–64% of liquid metal = good casting weight + RR)
      let castWeight = chargeKg * 0.96 * between(0.58, 0.64);
      const open = (await po.listLines({ open: 'true' })).filter((l) => l.pendingProductionQty > 0 && l.lineState === 'ACTIVE' && l.poState === 'ACTIVE' && dayjs.utc(l.poDate).add(3, 'day').toDate() <= date && l.poLineId !== exampleLineId)
        .sort((a, b) => new Date(a.committedDate) - new Date(b.committedDate));
      const targets = open.slice(0, int(3, 5));
      if (day.diff(START, 'day') >= 22 && day.diff(START, 'day') <= 75) {
        const ex = (await po.progressForLines(prisma, [exampleLineId]))[0];
        if (ex.pendingProductionQty > 0) targets.unshift({ poLineId: exampleLineId, itemId: items[17].id, unitWeight: 1.4, pendingProductionQty: ex.pendingProductionQty });
      }
      for (const t of targets) {
        if (castWeight <= 5) break;
        const uw = Number(t.unitWeight);
        const share = castWeight / Math.max(1, targets.length - targets.indexOf(t));
        const qty = Math.max(1, Math.min(Math.ceil(t.pendingProductionQty * between(0.98, 1.06)), Math.floor(share / uw)));
        if (qty < 1 || qty * uw > castWeight + uw) continue;
        const e = await production.createEntry(prodCtx, { entryDate: date, shift: pick(['A', 'B']), heatNo, poLineId: t.poLineId, qty, machineId: h === 0 ? furnace1.id : furnace2.id });
        castWeight -= qty * uw;
        // quality inspection — same/next day
        const rejPct = between(0.005, 0.065) * (rand() < 0.08 ? 2.5 : 1);
        const rejQty = Math.min(qty, Math.round(qty * rejPct));
        const rejections = [];
        let left = rejQty;
        while (left > 0) { const q = Math.min(left, Math.max(1, Math.round(rejQty * between(0.4, 1)))); const df = pickDefect(); rejections.push({ defectId: df.id, qty: q, reason: `${df.name} observed at fettling`, rootCause: ROOT[df.code], correctiveAction: 'Process parameters checked and operator briefed (demo)' }); left -= q; }
        const inspDate = day.add(rand() < 0.6 ? 0 : 1, 'day');
        if (!inspDate.isAfter(TODAY)) await production.createInspection(qaCtx, { inspectionDate: inspDate.toDate(), productionEntryId: e.id, inspectedQty: qty, rejections, stage: 'FINAL' });
      }
      // RR returns from runners/risers back into stock (no vendor, no price)
      const rrBack = round(chargeKg * 0.96 * between(0.12, 0.16), 0);
      await inventory.recordInward(storeCtx, { inwardDate: date, materialId: materials.RR.id, qty: rrBack, remarks: 'Runner & riser returns from production', qcStatus: 'ACCEPTED', paymentStatus: 'PAID' });
      stock.RR += rrBack;
    }

    // dispatch: example PO batches on fixed days
    for (const [offset, qty] of exampleBatches) {
      if (day.diff(START, 'day') === offset) {
        await dispatch.createDispatch(dispCtx, { dispatchDate: date, vehicleNo: `MH09 DX ${int(1000, 9999)}`, invoiceNo: `TI-${day.format('YYMMDD')}-${int(10, 99)}`, transporter: 'Demo Roadlines', lines: [{ poLineId: exampleLineId, qty }] });
      }
    }
    // regular dispatches: each customer roughly twice a week, FG available → dispatch to oldest lines
    for (const c of customers) {
      if (rand() > 0.3) continue;
      const lines = (await po.listLines({ customerId: c.id, open: 'true' })).filter((l) => l.poLineId !== exampleLineId && l.pendingCustomerQty > 0 && l.lineState === 'ACTIVE' && l.poState === 'ACTIVE' && l.fgAllocated > 0);
      const batchLines = lines.slice(0, 4).map((l) => ({ poLineId: l.poLineId, qty: rand() < 0.7 ? l.fgAllocated : Math.max(1, Math.floor(l.fgAllocated * between(0.4, 0.8))) })).filter((l) => l.qty > 0);
      if (batchLines.length) {
        await dispatch.createDispatch(dispCtx, { dispatchDate: date, vehicleNo: `MH${pick(['09', '10', '11', '12'])} ${pick(['AB', 'CD', 'EF', 'GH'])} ${int(1000, 9999)}`, driverName: `Driver ${int(1, 20)}`, transporter: pick(['Demo Roadlines', 'Sample Logistics', 'Test Transport Co.']), invoiceNo: `TI-${day.format('YYMMDD')}-${int(10, 99)}`, challanNo: `DC-${int(1000, 9999)}`, lines: batchLines });
      }
    }
    // close POs fully dispatched more than a week ago (some stay "awaiting closure")
    if (dow === 6) {
      const headers = await po.listPOs({ open: 'true' });
      for (const h of headers.filter((x) => x.status === 'FULLY_DISPATCHED' && x.state === 'ACTIVE' && x.id !== example.id)) {
        if (dayjs.utc(h.poDate).isBefore(day.subtract(25, 'day')) && rand() < 0.8) await po.closePO(ctx, h.id, { reason: 'All batches dispatched' });
      }
    }
  }

  // a purchase order cycle (approved, partially received, delayed)
  const pr = await purchase.createRequest(ctx, { requestDate: TODAY.subtract(9, 'day').toDate(), departmentId: depts.STORE.id, remarks: 'Monthly additives', lines: [{ materialId: materials.SILICON.id, qty: 300 }, { materialId: materials.INOCULANT.id, qty: 120 }] });
  await purchase.decideRequest(ctx, pr.id, 'APPROVED', 'OK');
  const order = await purchase.createOrder(ctx, { vendorId: vendors[4].id, poDate: TODAY.subtract(8, 'day').toDate(), expectedDate: TODAY.subtract(2, 'day').toDate(), requestId: pr.id, lines: [{ materialId: materials.SILICON.id, qty: 300, unitRate: 126, gstPct: 18 }, { materialId: materials.INOCULANT.id, qty: 120, unitRate: 194, gstPct: 18 }] });
  await purchase.setOrderStatus(ctx, order.id, 'APPROVED');
  await inventory.recordInward(storeCtx, { inwardDate: TODAY.subtract(3, 'day').toDate(), billNo: 'INV-DEMO-PO-1', vendorId: vendors[4].id, materialId: materials.SILICON.id, qty: 100, purchaseOrderLineId: order.lines[0].id, qcStatus: 'ACCEPTED' });
  const draft = await purchase.createOrder(ctx, { vendorId: vendors[7].id, poDate: TODAY.subtract(3, 'day').toDate(), expectedDate: TODAY.add(5, 'day').toDate(), lines: [{ materialId: materials['CO2 GAS CYLINDER'].id, qty: 20, unitRate: 960 }] });
  void draft;
  await purchase.createRequest(ctx, { requestDate: TODAY.subtract(1, 'day').toDate(), departmentId: depts.PROD.id, remarks: 'Bentonite running low', lines: [{ materialId: materials.BENTONITE.id, qty: 8000, requiredBy: TODAY.add(4, 'day').toDate() }] });

  // stock verification (pending approval) with variances
  await inventory.createVerification(storeCtx, {
    verificationDate: TODAY.subtract(1, 'day').toDate(), remarks: 'Month-end physical count (demo)', postAdjustments: true,
    lines: await Promise.all(['PIG IRON', 'CI SCRAP', 'MS SCRAP', 'CARBON', 'MANGANESE'].map(async (n) => {
      const book = Number(await inventory.bookQty(prisma, materials[n].id, TODAY.subtract(1, 'day').toDate()));
      return { materialId: materials[n].id, physicalQty: Math.max(0, round(book * between(0.95, 1.02), 1)) };
    })),
  });
  await inventory.requestAdjustment(storeCtx, { materialId: materials['SAFETY GLOVES'].id, adjustmentDate: TODAY.toDate(), qty: -6, reason: 'Damaged pairs found in store' });

  // production plans (legacy AMS) for this and last month
  for (const m of [TODAY.subtract(1, 'month'), TODAY]) {
    const lines = items.slice(0, 12).map((it) => ({ itemId: it.id, plannedQty: Number(it.unitWeight) > 40 ? int(10, 40) : int(60, 400), priority: pick(['HIGH', 'MEDIUM', 'LOW']) }));
    await production.savePlan(ctx, { month: m.format('YYYY-MM'), name: `AMS ${m.format('MMM YYYY').toUpperCase()}`, lines });
  }

  // attendance — last 45 days
  const active = employees.filter((e) => e.status === 'ACTIVE');
  for (let day = TODAY.subtract(45, 'day'); !day.isAfter(TODAY); day = day.add(1, 'day')) {
    if (day.day() === 0) continue;
    await prisma.attendance.createMany({ data: active.map((e) => {
      const r = rand();
      const status = r < 0.86 ? 'PRESENT' : r < 0.92 ? 'HALF_DAY' : r < 0.97 ? 'ABSENT' : 'LEAVE';
      const contract = ['contract', 'contract MM'].includes(e.reportType);
      return { employeeId: e.id, date: day.toDate(), status, hoursWorked: status === 'PRESENT' ? 8 : status === 'HALF_DAY' ? 4 : 0, otHours: status === 'PRESENT' && rand() < 0.25 ? int(1, 3) : 0, outputQty: contract && status !== 'ABSENT' && status !== 'LEAVE' ? int(250, 520) : null, createdById: users['hr.user'].id };
    }) });
  }

  // safety + management KPIs
  const safety = [[40, 'ACCIDENT', 'HIGH', 'Fettling bay', 'Minor hand injury while removing risers — first aid given'], [26, 'INCIDENT', 'MEDIUM', 'Melting shop', 'Metal splash during tapping, no injury'], [12, 'NEAR_MISS', 'LOW', 'Moulding line', 'Loose sling noticed on mould box crane'], [5, 'NEAR_MISS', 'LOW', 'Store', 'Stack of pig iron leaning'], [2, 'NEAR_MISS', 'MEDIUM', 'Pouring area', 'Ladle pre-heat skipped — caught by supervisor'], [0, 'NEAR_MISS', 'LOW', 'Core shop', 'Resin spill near walkway']];
  for (const [ago, type, severity, location, description] of safety) await prisma.safetyIncident.create({ data: { incidentDate: TODAY.subtract(ago, 'day').toDate(), type, severity, location, description, reportedBy: 'Safety officer (demo)', actionTaken: 'Toolbox talk conducted' } });
  for (let m = TODAY.subtract(2, 'month').startOf('month'); !m.isAfter(TODAY, 'month'); m = m.add(1, 'month')) {
    await prisma.managementKpi.create({ data: { name: 'Power consumption', periodStart: m.toDate(), periodEnd: m.endOf('month').startOf('day').toDate(), value: int(620, 690), target: 650, unit: 'kWh/t', higherIsBetter: false } });
    await prisma.managementKpi.create({ data: { name: 'Customer complaints', periodStart: m.toDate(), periodEnd: m.endOf('month').startOf('day').toDate(), value: int(0, 3), target: 1, unit: 'nos', higherIsBetter: false } });
  }

  // ───── IT infrastructure (fictional) ─────
  const server = await prisma.itAsset.create({ data: { assetTag: 'AST-0001', name: 'ERP Application Server', category: 'SERVER', hostname: 'erp-app-01', ipAddress: '192.168.10.10', os: 'Ubuntu Server 24.04 LTS', cpu: '8 vCPU', ramGb: 32, storageGb: 1000, diskUsedPct: 41, location: 'Server room', manufacturer: 'Demo OEM', status: 'ACTIVE', purchaseDate: D0('2025-06-10'), warrantyUntil: D0('2028-06-09') } });
  const nas = await prisma.itAsset.create({ data: { assetTag: 'AST-0002', name: 'Backup NAS', category: 'STORAGE', hostname: 'nas-01', ipAddress: '192.168.10.20', os: 'NAS OS', ramGb: 8, storageGb: 8000, diskUsedPct: 87, location: 'Server room', status: 'ACTIVE', warrantyUntil: D0('2027-01-31') } });
  await prisma.itAsset.create({ data: { assetTag: 'AST-0003', name: 'Core Switch 24-port', category: 'NETWORK', ipAddress: '192.168.10.2', location: 'Server room', status: 'ACTIVE' } });
  await prisma.itAsset.create({ data: { assetTag: 'AST-0004', name: 'Firewall / Gateway', category: 'NETWORK', ipAddress: '192.168.10.1', os: 'Firewall OS', location: 'Server room', status: 'ACTIVE' } });
  await prisma.itAsset.create({ data: { assetTag: 'AST-0005', name: 'UPS 3 kVA', category: 'UPS', location: 'Server room', status: 'ACTIVE' } });
  for (let i = 0; i < 6; i++) await prisma.itAsset.create({ data: { assetTag: `AST-${String(6 + i).padStart(4, '0')}`, name: `Workstation ${['Store', 'Dispatch', 'Quality', 'Production', 'HR', 'Purchase'][i]}`, category: 'WORKSTATION', hostname: `ws-${i + 1}`, ipAddress: `192.168.10.${101 + i}`, os: 'Windows 11 Pro', ramGb: 16, storageGb: 512, diskUsedPct: int(30, 70), location: ['Store', 'Dispatch', 'Quality lab', 'Production office', 'HR office', 'Purchase office'][i], status: 'ACTIVE' } });
  await prisma.$executeRaw`INSERT INTO document_sequences (key, value) VALUES ('CODE-AST', 11)`;
  await prisma.appService.create({ data: { name: 'ERP API', hostAssetId: server.id, serviceType: 'API', url: `http://localhost:${env.PORT}/api/health`, port: env.PORT, version: '1.0.0', monitor: true } });
  await prisma.appService.create({ data: { name: 'PostgreSQL', hostAssetId: server.id, serviceType: 'DATABASE', port: 5432, version: '16', monitor: false, status: 'UP' } });
  await prisma.appService.create({ data: { name: 'Nightly backup (pg_dump)', hostAssetId: nas.id, serviceType: 'BACKUP', monitor: false, status: 'UNKNOWN', notes: 'docker compose --profile backup up -d' } });
  await prisma.softwareLicense.createMany({ data: [
    { name: 'Office suite (demo)', vendor: 'Demo vendor', licenseType: 'Subscription', seats: 12, seatsUsed: 10, reference: 'SUB-DEMO-001', expiresOn: TODAY.add(18, 'day').toDate(), cost: 54000 },
    { name: 'Antivirus (demo)', vendor: 'Demo vendor', licenseType: 'Annual', seats: 15, seatsUsed: 13, reference: 'AV-DEMO-77', expiresOn: TODAY.add(140, 'day').toDate(), cost: 18000 },
    { name: 'Power BI Pro (demo)', vendor: 'Microsoft', licenseType: 'Per user', seats: 3, seatsUsed: 2, reference: 'PBI-DEMO', expiresOn: TODAY.add(300, 'day').toDate() },
  ] });
  for (let i = 7; i >= 1; i--) {
    const ok = i !== 4;
    await prisma.backupRecord.create({ data: { startedAt: TODAY.subtract(i, 'day').hour(1).toDate(), finishedAt: TODAY.subtract(i, 'day').hour(1).minute(4).toDate(), status: ok ? 'SUCCESS' : 'FAILED', sizeBytes: ok ? BigInt(int(40, 60) * 1024 * 1024) : null, location: `demo://nas-01/backups/mangesh_erp-${TODAY.subtract(i, 'day').format('YYYYMMDD')}.sql.gz`, message: ok ? 'Demo record' : 'Disk quota exceeded on NAS (demo)' } });
  }
  await prisma.maintenanceRecord.create({ data: { assetId: server.id, maintenanceDate: TODAY.subtract(80, 'day').toDate(), type: 'PREVENTIVE', description: 'OS patching and disk health check', performedBy: 'IT admin (demo)', nextDueDate: TODAY.add(10, 'day').toDate() } });
  await prisma.maintenanceRecord.create({ data: { assetId: nas.id, maintenanceDate: TODAY.subtract(20, 'day').toDate(), type: 'CORRECTIVE', description: 'Replaced failed drive in bay 3', performedBy: 'Vendor engineer (demo)', cost: 9800 } });

  // ───── finish: snapshots, alerts, MV ─────
  process.env.ERP_SILENT_ALERTS = 'false';
  const scheduler = require('../src/jobs/scheduler');
  await scheduler.snapshotStock();
  await scheduler.runAlertScan();
  await scheduler.refreshMaterializedViews();

  const counts = await Promise.all(['customerPO', 'customerPOLine', 'dispatch', 'productionEntry', 'qualityInspection', 'materialInward', 'materialConsumption', 'heat', 'alert'].map(async (m) => `${m}: ${await prisma[m].count()}`));
  console.log(`\n✔ Demo data ready in ${((Date.now() - t0) / 1000).toFixed(0)} s\n  ${counts.join('\n  ')}`);
  console.log(`\n  Users: ${userDefs.map((u) => u[0]).join(', ')}\n  Password for every demo user: the SEED_DEMO_PASSWORD value in .env\n`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { await new Promise((r) => setTimeout(r, 500)); await prisma.$disconnect(); });
