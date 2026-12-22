'use strict';
const { prisma } = require('../config/prisma');

/** Defaults for every configurable rule (docs/BUSINESS_RULES.md §10). */
const DEFAULT_SETTINGS = {
  'inventory.moderateFactor': { value: 1.5, description: 'Stock below min × factor is MODERATE (BR-23)' },
  'inventory.valuationMethod': { value: 'WEIGHTED_AVG', description: 'WEIGHTED_AVG or LATEST (BR-27)' },
  'inventory.blockNegative': { value: false, description: 'Block consumption that would make book stock negative (BR-25)' },
  'inventory.coverageWindowDays': { value: 30, description: 'Days of consumption history for stock coverage (BR-28)' },
  'inventory.slowMovingDays': { value: 60, description: 'No consumption for N days ⇒ slow-moving (BR-29)' },
  'inventory.varianceAlertPct': { value: 5, description: 'Verification variance % that raises an alert' },
  'inventory.consumptionSpikeFactor': { value: 2, description: 'Daily consumption > factor × 30-day average ⇒ spike alert' },
  'purchase.defaultGstPct': { value: 18, description: 'Default GST % for purchases (BR-30)' },
  'purchase.priceAlertPct': { value: 10, description: 'Price increase % that raises an alert (BR-34)' },
  'purchase.landedCostIncludesGst': { value: false, description: 'Include GST in landed cost (BR-30)' },
  'po.defaultLeadDays': { value: 15, description: 'Committed date = PO date + N days by default (BR-42)' },
  'po.producedBasis': { value: 'GOOD', description: 'GOOD (produced − rejected) or GROSS (BR-43)' },
  'po.allowShortClose': { value: true, description: 'Allow closing a PO with pending quantity (with reason) (BR-47)' },
  'po.dueSoonDays': { value: 3, description: 'Alert when committed date is within N days (BR-51)' },
  'dispatch.blockOnNoStock': { value: false, description: 'Block dispatch beyond finished-goods stock (BR-48)' },
  'production.requireApproval': { value: false, description: 'Production entries need manager approval (BR-65)' },
  'production.belowTargetPct': { value: 80, description: 'Alert when month-to-date achievement is below N% of pro-rata target' },
  'quality.rejectionAlertPct': { value: 5, description: 'Item rejection % (7 days) that raises an alert (BR-73)' },
  'quality.repeatDefectCount': { value: 3, description: 'Same defect on N inspections in 7 days ⇒ alert (BR-73)' },
  'quality.rejectionCostPerKg': { value: null, description: 'Costing rate ₹/kg for rejection cost (BR-71). Empty = not shown' },
  'hr.standardWorkingDays': { value: 26, description: 'Working days per month assumed for daily-wage workers when no muster/attendance is entered' },
  'hr.pfEmployerPct': { value: 12, description: 'Employer PF contribution % of basic (labour cost)' },
  'hr.pfWageCeiling': { value: 15000, description: 'Monthly basic ceiling for employer PF (₹)' },
  'hr.esiEmployerPct': { value: 3.25, description: 'Employer ESI contribution % of gross (labour cost)' },
  'hr.esiGrossLimit': { value: 21000, description: 'ESI applies when monthly gross is at or below this (₹)' },
  'hr.standardShiftHours': { value: 10, description: 'Normal working hours per day pre-filled on the attendance sheet' },
  'hr.pfEmployeePct': { value: 12, description: 'Employee PF deduction % of basic (salary slip)' },
  'hr.esiEmployeePct': { value: 0.75, description: 'Employee ESI deduction % of gross when ESI applies (salary slip)' },
  'hr.professionalTax': { value: 0, description: 'Professional tax deducted per month on salary slips (₹, 0 = not shown)' },
  'hr.contractRateUnit': { value: 'PER_KG', description: 'Unit of contract worker rates: PER_KG or PER_PIECE (BR-81)' },
  'alerts.scanIntervalMinutes': { value: 15, description: 'Scheduled alert evaluation interval (BR-91)' },
  'infra.diskWarnPct': { value: 85, description: 'Disk usage % that raises an infrastructure alert' },
  'infra.backupMaxAgeHours': { value: 26, description: 'Alert when the last successful backup is older than N hours' },
  'company.name': { value: 'Mangesh Alloys', description: 'Company name shown in reports' },
  'company.address': { value: '', description: 'Company address printed on salary slips and documents' },
  'ai.enabled': { value: true, description: 'AI assistant switched on for the whole system (chat, AI page and insights)' },
  'ai.askButton': { value: true, description: 'Show the floating "Ask AI" button on every page' },
  'system.demoData': { value: false, description: 'Shows the "Development / demo data" banner. Set false after importing real data.' },
};

let cache = null;
let cacheAt = 0;

async function loadAll() {
  if (cache && Date.now() - cacheAt < 15_000) return cache;
  const rows = await prisma.systemSetting.findMany();
  const map = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) map[k] = v.value;
  for (const r of rows) map[r.key] = r.value;
  cache = map;
  cacheAt = Date.now();
  return map;
}

async function get(key) {
  const all = await loadAll();
  return key in all ? all[key] : DEFAULT_SETTINGS[key]?.value;
}

async function list() {
  const all = await loadAll();
  return Object.entries(DEFAULT_SETTINGS).map(([key, def]) => ({ key, value: all[key], default: def.value, description: def.description }));
}

async function set(key, value, userId) {
  if (!(key in DEFAULT_SETTINGS)) throw Object.assign(new Error(`Unknown setting ${key}`), { status: 400 });
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value, description: DEFAULT_SETTINGS[key].description, updatedById: userId },
    update: { value, updatedById: userId },
  });
  cache = null;
}

const invalidate = () => { cache = null; };

module.exports = { get, list, set, loadAll, invalidate, DEFAULT_SETTINGS };
