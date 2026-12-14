'use strict';
/**
 * Imports a company "Closing stock as on DD-MM-YYYY.xlsx" (sheets RM + CASTING) as a DRAFT closing stock.
 *   node scripts/import-closing-stock.js "<file.xlsx>" [--replace]
 * The workbook is only read. Names are linked to materials / items when they match; unmatched rows are kept as typed.
 */
process.env.ERP_SILENT_ALERTS = 'true';
process.env.DISABLE_JOBS = 'true';
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'warn';
const XLSX = require('xlsx');
const { prisma } = require('../src/config/prisma');
const closing = require('../src/services/closingStockService');

const file = process.argv[2];
if (!file) { console.error('Usage: node scripts/import-closing-stock.js "<file.xlsx>" [--replace]'); process.exit(1); }

const tokens = (s) => String(s || '').toUpperCase().replace(/\*/g, 'X').replace(/\bMM\b/g, '').replace(/[^A-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean).sort().join(' ');
const numOrNull = (v) => { if (v === null || v === undefined || v === '') return null; const x = typeof v === 'number' ? v : Number(String(v).replace(/[₹,\s]/g, '')); return Number.isFinite(x) ? +x.toFixed(4) : null; };

(async () => {
  const wb = XLSX.readFile(file, { cellDates: false });
  const sheet = (name) => wb.Sheets[wb.SheetNames.find((s) => s.trim().toUpperCase() === name)];
  const rmRows = XLSX.utils.sheet_to_json(sheet('RM'), { header: 1, defval: null });
  const csRows = XLSX.utils.sheet_to_json(sheet('CASTING'), { header: 1, defval: null });
  const title = String(rmRows[0]?.[0] || csRows[0]?.[0] || '');
  const m = title.match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (!m) throw new Error(`No "as on" date found in title: ${title}`);
  const asOn = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;

  const materials = await prisma.material.findMany({ where: { deletedAt: null }, select: { id: true, name: true } });
  const items = await prisma.item.findMany({ where: { deletedAt: null }, select: { id: true, name: true, customer: { select: { name: true } } } });
  const matByTok = new Map(materials.map((x) => [tokens(x.name), x]));
  const itemByTok = new Map(); for (const x of items) { const k = tokens(x.name); if (!itemByTok.has(k)) itemByTok.set(k, x); }

  const rh = rmRows.findIndex((r) => String(r?.[0] || '').trim().toUpperCase() === 'ITEM');
  const rmLines = [];
  for (const r of rmRows.slice(rh + 1)) {
    const name = String(r[0] || '').trim();
    if (!name || /^TOTAL/i.test(name)) continue;
    const mat = matByTok.get(tokens(name));
    // the sheet's STOCK column is sometimes typed without opening/inward/used — keep it as the opening so book stock is preserved
    const opening = numOrNull(r[1]); const inward = numOrNull(r[2]); const used = numOrNull(r[3]); const stock = numOrNull(r[4]);
    const noMovement = opening === null && inward === null && used === null;
    rmLines.push({ materialId: mat?.id || null, name, openingQty: noMovement ? stock : opening, inwardQty: inward, usedQty: used, physicalQty: numOrNull(r[5]), rate: numOrNull(r[7]), remarks: mat ? null : 'Not linked to a material' });
  }
  const ch = csRows.findIndex((r) => String(r?.[1] || '').trim().toUpperCase() === 'ITEM');
  const castingLines = [];
  let ratePerKg = closing.DEFAULT_CASTING_RATE;
  for (const r of csRows.slice(ch + 1)) {
    const name = String(r[1] || '').trim();
    if (!name) continue;
    const it = itemByTok.get(tokens(name));
    castingLines.push({ itemId: it?.id || null, name, customer: String(r[2] || '').trim() || it?.customer?.name || null, qty: numOrNull(r[3]), unitWeight: numOrNull(r[4]), remarks: it ? null : 'Not linked to an item' });
  }
  // casting rate: TOTAL AMT ÷ TOTAL WEIGHT
  const tw = csRows.find((r) => /TOTAL WEIGHT/i.test(String(r?.[3] || '')));
  const ta = csRows.find((r) => /TOTAL AMT/i.test(String(r?.[3] || '')));
  if (tw && ta && numOrNull(tw[5])) ratePerKg = +(numOrNull(ta[5]) / numOrNull(tw[5])).toFixed(2);

  const admin = await prisma.user.findFirst({ where: { username: 'admin' } });
  const ctx = { user: { id: admin.id, fullName: admin.fullName, roleCode: 'SUPER_ADMIN', permissions: new Set() }, ip: 'closing-import' };
  const existing = await prisma.closingStock.findUnique({ where: { asOn: new Date(`${asOn}T00:00:00.000Z`) } });
  if (existing && !process.argv.includes('--replace')) throw new Error(`${existing.closingNo} already exists for ${asOn}; pass --replace to overwrite the draft`);
  const c = await closing.save(ctx, existing?.id || null, { asOn, castingRatePerKg: ratePerKg, remarks: `Imported from "${require('path').basename(file)}"`, rmLines, castingLines });
  console.log(`${c.closingNo} as on ${asOn}: ${c.rmLines.length} RM lines (${c.rmLines.filter((l) => l.materialId).length} linked), ${c.castingLines.length} casting lines (${c.castingLines.filter((l) => l.itemId).length} linked)`);
  console.log(`RM ₹${c.totals.rmValue}  castings ${c.totals.castingWeight} kg × ₹${ratePerKg} = ₹${c.totals.castingValue}  total ₹${c.totals.totalValue}`);
  console.log('Unlinked RM:', c.rmLines.filter((l) => !l.materialId).map((l) => l.name).join(', ') || '—');
  console.log('Unlinked castings:', c.castingLines.filter((l) => !l.itemId).map((l) => l.name).join(', ') || '—');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
