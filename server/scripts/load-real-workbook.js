'use strict';
/**
 * One-time switch from demo data to the company's real workbook.
 *
 *   node scripts/load-real-workbook.js "<path to workbook>" --wipe-demo
 *
 *  1. Wipes all ERP tables (take a pg_dump first; see backups/).
 *  2. Recreates the base configuration: permissions, roles, departments, settings, units,
 *     stock locations and the `admin` user (password = SEED_DEMO_PASSWORD, must be changed).
 *  3. Imports the workbook sheet by sheet through the normal import pipeline (preview → commit),
 *     so every row ends as SUCCESS / FAILED / SKIPPED with a reason and each batch can be rolled back.
 * The workbook itself is only read, never modified.
 */
process.env.ERP_SILENT_ALERTS = 'true';
process.env.DISABLE_JOBS = 'true';
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'warn';

const fs = require('fs');
const path = require('path');
const env = require('../src/config/env');
const { prisma, Prisma } = require('../src/config/prisma');
const { PERMISSIONS, ROLES, DEPARTMENTS, ALL_PERMISSIONS } = require('../src/config/permissions');
const { DEFAULT_SETTINGS } = require('../src/services/settingsService');
const { hashPassword } = require('../src/services/authService');
const importer = require('../src/services/import/importService');
const inventory = require('../src/services/inventoryService');
const XLSX = require('xlsx');
const { nameKey } = require('../src/utils/normalize');

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('Usage: node scripts/load-real-workbook.js "<workbook.xlsx>" --wipe-demo'); process.exit(1); }
if (!process.argv.includes('--wipe-demo')) { console.error('Refusing to run without --wipe-demo (this deletes all current ERP data).'); process.exit(1); }

const PLAN = [
  // [target, sheet, options]
  ['customers', 'CUSTOMER', {}],
  ['vendors', 'RM MASTER', {}],
  ['materials', 'RM MASTER', {}],
  ['items', 'ITEM MASTER DATA', { createMissingMasters: true }],
  ['employees', 'EMPLOYEE MASTER', {}],
  ['rm-inward', 'RM INWARD', { priceMode: 'AMOUNT', createMissingMasters: true }],
  ['rm-used', 'RM USED', { fixHeatCodes: true }],
  ['customer-pos', 'po2', { skipNoPoNumber: true, closedAsClosed: true, createMissingMasters: true }],
  ['production-history', 'PRODUCTION', { fixHeatCodes: true }],
  ['rejection-details', 'REJECTION', { fixHeatCodes: false }],
  ['dispatch-history', 'DISPATCH', { createMissingMasters: true }],
];

async function wipe() {
  const tables = await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

async function baseSetup() {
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
  await prisma.systemSetting.update({ where: { key: 'system.demoData' }, data: { value: false } });
  for (const [code, name, aliases] of [['KG', 'Kilogram', ['KGS', 'kg', 'Kgs']], ['NOS', 'Numbers', ['Nos', 'nos', 'PCS', 'PC']], ['PAIR', 'Pair', ['Pair']], ['LTR', 'Litre', ['ltr', 'LITRE']], ['MT', 'Metric tonne', ['TON']]]) {
    await prisma.unitOfMeasure.create({ data: { code, name, aliases } });
  }
  await prisma.stockLocation.create({ data: { code: 'MAIN', name: 'Main Store', isDefault: true } });
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password) throw new Error('SEED_DEMO_PASSWORD missing in server/.env');
  const admin = await prisma.user.create({ data: { username: 'admin', fullName: 'System Administrator', roleId: roles.SUPER_ADMIN.id, departmentId: depts.IT.id, passwordHash: await hashPassword(password), mustChangePassword: true } });
  return { user: { id: admin.id, fullName: admin.fullName, roleCode: 'SUPER_ADMIN', permissions: new Set(ALL_PERMISSIONS) }, ip: 'real-data-load' };
}

async function main() {
  console.log(`Database: ${new URL(env.DATABASE_URL).pathname.slice(1)} — wiping demo data …`);
  await wipe();
  const ctx = await baseSetup();
  const buffer = fs.readFileSync(file);
  const ins = await importer.inspect(ctx, { originalname: path.basename(file), buffer, size: buffer.length });
  const sheetName = (want) => ins.sheets.find((s) => s.name.trim().toUpperCase() === want.toUpperCase())?.name;
  const report = [];
  for (const [target, sheet, options] of PLAN) {
    const name = sheetName(sheet);
    if (!name) { report.push({ target, sheet, note: 'sheet not found' }); continue; }
    const t0 = Date.now();
    const pv = await importer.preview(ctx, { token: ins.token, sheetName: name, target, options });
    if (pv.missingRequired.length) { report.push({ target, sheet, note: `missing required columns: ${pv.missingRequired.join(', ')}` }); continue; }
    const mapped = Object.entries(pv.mapping).map(([k, i]) => `${k}←${pv.headers[i]}`).join(', ');
    const b = await importer.commit(ctx, pv.batchId, { duplicatePolicy: 'skip' });
    const row = { target, sheet, batch: b.id, rows: pv.summary.total, success: b.successRows, failed: b.failedRows, skipped: b.skippedRows, sec: Math.round((Date.now() - t0) / 1000) };
    report.push(row);
    console.log(`✓ ${target.padEnd(20)} ${sheet.padEnd(18)} batch #${b.id}: ${b.successRows} ok, ${b.failedRows} failed, ${b.skippedRows} skipped  (${row.sec}s)\n    mapping: ${mapped}`);
  }
  // The workbook's RM STOCK sheet = physical count on 31-10-2026 + inward − used after it.
  // Post that count as an approved physical verification so ERP stock follows the same basis.
  const wb = XLSX.read(buffer, { dense: true, cellDates: false });
  const stockSheet = wb.SheetNames.find((s) => s.trim().toUpperCase() === 'RM STOCK NEW');
  if (stockSheet) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[stockSheet], { header: 1, defval: null });
    const hdr = rows.findIndex((r) => r && String(r[0] || '').trim().toUpperCase() === 'MATERIAL');
    const col = rows[hdr].findIndex((h) => /PHYSICAL STOCK \d/i.test(String(h || '')));
    const date = new Date(Date.UTC(+String(rows[hdr][col]).match(/(\d{4})$/)[1], +String(rows[hdr][col]).match(/-(\d{2})-/)[1] - 1, +String(rows[hdr][col]).match(/(\d{2})-/)[1]));
    const mats = new Map((await prisma.material.findMany()).map((m) => [m.nameKey, m]));
    const lines = []; const missing = [];
    for (const r of rows.slice(hdr + 1)) {
      if (!r?.[0] || typeof r[col] !== 'number') continue;
      const m = mats.get(nameKey(r[0]));
      if (m) lines.push({ materialId: m.id, physicalQty: r[col], remarks: 'From workbook RM STOCK New' }); else missing.push(r[0]);
    }
    const v = await inventory.createVerification(ctx, { verificationDate: date, remarks: `Physical stock as on ${date.toISOString().slice(0, 10)} from workbook sheet "${stockSheet}"`, postAdjustments: true, lines });
    await inventory.decideVerification(ctx, v.id, true, 'Physical count supplied in company workbook');
    console.log(`✓ physical stock ${date.toISOString().slice(0, 10)}: ${lines.length} materials adjusted (${v.verificationNo})${missing.length ? `; not in RM MASTER: ${missing.join(', ')}` : ''}`);
    report.push({ target: 'physical-stock', sheet: stockSheet, verification: v.verificationNo, materials: lines.length, missing });
  }
  await prisma.$executeRawUnsafe('REFRESH MATERIALIZED VIEW reporting.mv_monthly_summary').catch(() => {});
  fs.writeFileSync(path.join(env.uploadDir, 'real-load-report.json'), JSON.stringify(report, null, 2));
  console.log('\nDone. Per-row results: Administration → Import history (or GET /api/v1/imports/<batch>/errors).');
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
