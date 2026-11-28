'use strict';
const cron = require('node-cron');
const logger = require('../config/logger');
const { prisma } = require('../config/prisma');
const env = require('../config/env');
const settings = require('../services/settingsService');
const inventory = require('../services/inventoryService');
const po = require('../services/poService');
const production = require('../services/productionService');
const purchase = require('../services/purchaseService');
const it = require('../services/itService');
const imports = require('../services/import/importService');
const { today } = require('../utils/dates');

let running = false;

/** Time-based alert evaluation (BR-91). Guarded so overlapping runs never happen. */
async function runAlertScan() {
  if (running) return;
  running = true;
  const t0 = Date.now();
  try {
    await inventory.evaluateAllMaterialAlerts();
    const spikes = await inventory.evaluateConsumptionSpikes();
    await require('../services/alertService').reconcile(['CONSUMPTION_SPIKE'], spikes);
    await po.evaluatePoAlerts();
    await production.evaluateProductionAlerts();
    await production.evaluateMaterialQualityAlerts();
    await purchase.evaluatePurchaseAlerts();
    await it.evaluateInfraAlerts();
    logger.info({ ms: Date.now() - t0 }, 'alert scan complete');
  } catch (e) {
    logger.error({ err: e }, 'alert scan failed');
  } finally {
    running = false;
  }
}

/** Daily stock snapshot (book qty + value per material) for valuation trends. */
async function snapshotStock() {
  const data = await inventory.stockList();
  const d = today();
  for (const r of data.rows) {
    await prisma.stockSnapshot.upsert({
      where: { snapshotDate_materialId: { snapshotDate: d, materialId: r.id } },
      create: { snapshotDate: d, materialId: r.id, bookQty: r.bookQty, valuationRate: r.valuationRate, value: r.value },
      update: { bookQty: r.bookQty, valuationRate: r.valuationRate, value: r.value },
    });
  }
  logger.info({ materials: data.rows.length }, 'stock snapshot written');
}

async function refreshMaterializedViews() {
  try {
    await prisma.$executeRawUnsafe('REFRESH MATERIALIZED VIEW CONCURRENTLY reporting.mv_monthly_summary');
  } catch (e) {
    await prisma.$executeRawUnsafe('REFRESH MATERIALIZED VIEW reporting.mv_monthly_summary').catch((err) => logger.warn({ err }, 'MV refresh failed'));
  }
}

function start() {
  if (env.DISABLE_JOBS === 'true') { logger.info('scheduled jobs disabled'); return; }
  settings.get('alerts.scanIntervalMinutes').then((m) => {
    const minutes = Math.max(1, Math.min(59, Number(m) || 15));
    cron.schedule(`*/${minutes} * * * *`, runAlertScan);
    logger.info({ minutes }, 'alert scan scheduled');
  });
  cron.schedule('55 23 * * *', () => snapshotStock().catch((e) => logger.error({ err: e }, 'snapshot failed')), { timezone: 'Asia/Kolkata' });
  cron.schedule('*/30 * * * *', refreshMaterializedViews);
  cron.schedule('*/5 * * * *', () => it.checkServices().catch((e) => logger.warn({ err: e }, 'service checks failed')));
  cron.schedule('15 3 * * *', () => imports.cleanupUploads());
  // first scan shortly after boot
  setTimeout(() => { runAlertScan(); refreshMaterializedViews(); snapshotStock().catch(() => {}); }, 8000);
}

module.exports = { start, runAlertScan, snapshotStock, refreshMaterializedViews };
