'use strict';
/** IT infrastructure workspace: assets, services/uptime, backups, licences, DB info, system logs. */
const fs = require('fs');
const path = require('path');
const os = require('os');
const env = require('../config/env');
const logger = require('../config/logger');
const { prisma } = require('../config/prisma');
const settings = require('./settingsService');
const alerts = require('./alertService');
const { addDays, today, diffDays } = require('../utils/dates');

async function databaseInfo() {
  const [[size], [ver], [conns], tables] = await Promise.all([
    prisma.$queryRaw`SELECT pg_database_size(current_database()) AS bytes, current_database() AS name`,
    prisma.$queryRaw`SELECT version() AS version`,
    prisma.$queryRaw`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE state = 'active')::int AS active FROM pg_stat_activity WHERE datname = current_database()`,
    prisma.$queryRaw`SELECT relname AS table, n_live_tup::bigint AS rows, pg_total_relation_size(relid) AS bytes
                     FROM pg_stat_user_tables WHERE schemaname = 'public' ORDER BY pg_total_relation_size(relid) DESC LIMIT 12`,
  ]);
  const migrations = await prisma.$queryRaw`SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY finished_at DESC NULLS LAST LIMIT 5`;
  return {
    name: size.name, sizeBytes: Number(size.bytes), version: ver.version.split(',')[0], connections: conns, migrations,
    largestTables: tables.map((t) => ({ table: t.table, rows: Number(t.rows), bytes: Number(t.bytes) })),
  };
}

function hostInfo() {
  return {
    hostname: os.hostname(), platform: `${os.type()} ${os.release()}`, arch: os.arch(), cpus: os.cpus().length,
    totalMemGb: +(os.totalmem() / 1024 ** 3).toFixed(1), freeMemGb: +(os.freemem() / 1024 ** 3).toFixed(1),
    uptimeHours: +(os.uptime() / 3600).toFixed(1), nodeVersion: process.version, apiUptimeHours: +(process.uptime() / 3600).toFixed(2),
  };
}

/** Last N lines of the structured application log (JSON lines). */
function logTail({ lines = 200, level } = {}) {
  const file = logger.logFile;
  if (!fs.existsSync(file)) return [];
  const stat = fs.statSync(file);
  const readBytes = Math.min(stat.size, 1024 * 1024);
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(readBytes);
  fs.readSync(fd, buf, 0, readBytes, stat.size - readBytes);
  fs.closeSync(fd);
  const minLevel = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 }[level] || 0;
  return buf.toString('utf8').split('\n').filter(Boolean).slice(-5000)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((x) => x && x.level >= minLevel)
    .slice(-lines)
    .reverse()
    .map((x) => ({ time: x.time, level: x.level, msg: x.msg, url: x.req?.url || x.url, status: x.res?.statusCode, user: x.user, err: x.err?.message }));
}

/** Scan the backup directory (filled by the docker backup service) and record new backups. */
async function syncBackupsFromDisk() {
  const dir = env.backupDir;
  if (!fs.existsSync(dir)) return 0;
  const files = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(sql|gz|dump|backup)$/i.test(f.name) && !f.isSymbolicLink()) files.push(p);
    }
  };
  try { walk(dir); } catch { return 0; }
  let added = 0;
  for (const p of files) {
    const st = fs.statSync(p);
    const exists = await prisma.backupRecord.findFirst({ where: { location: p } });
    if (exists) continue;
    await prisma.backupRecord.create({ data: { startedAt: st.mtime, finishedAt: st.mtime, status: st.size > 0 ? 'SUCCESS' : 'FAILED', sizeBytes: BigInt(st.size), location: p, message: st.size > 0 ? 'Detected on disk' : 'Empty backup file' } });
    added++;
  }
  return added;
}

async function checkServices() {
  const services = await prisma.appService.findMany({ where: { monitor: true, url: { not: null } } });
  for (const s of services) {
    const started = Date.now();
    let up = false;
    let message = null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(s.url, { signal: ctrl.signal, method: 'GET' });
      clearTimeout(timer);
      up = res.status < 500;
      message = `HTTP ${res.status}`;
    } catch (e) {
      message = e.name === 'AbortError' ? 'Timeout' : e.message;
    }
    const latencyMs = Date.now() - started;
    await prisma.uptimeCheck.create({ data: { serviceId: s.id, up, latencyMs, message } });
    await prisma.appService.update({ where: { id: s.id }, data: { status: up ? 'UP' : 'DOWN', lastCheckedAt: new Date() } });
    const key = `SERVICE_DOWN:service:${s.id}`;
    if (!up) {
      await alerts.raise({ dedupeKey: key, type: 'SERVICE_DOWN', category: 'INFRASTRUCTURE', severity: 'HIGH', departmentCode: 'IT', entityType: 'appService', entityId: s.id,
        link: '/it', title: `Service down: ${s.name}`, message: `${s.url} — ${message}` });
    } else await alerts.resolve(key, 'Service is up');
  }
}

async function evaluateInfraAlerts() {
  // Hosted database (e.g. Neon): backups / point-in-time restore are done by the provider, not local dumps
  if (env.MANAGED_BACKUPS) await alerts.resolve('BACKUP_FAILURE:database', `Backups managed by ${env.MANAGED_BACKUPS}`);
  else await evaluateBackupAlert();
  await evaluateOtherInfraAlerts();
}

async function evaluateBackupAlert() {
  await syncBackupsFromDisk().catch(() => {});
  const maxAge = Number(await settings.get('infra.backupMaxAgeHours'));
  const last = await prisma.backupRecord.findFirst({ where: { status: 'SUCCESS' }, orderBy: { startedAt: 'desc' } });
  const lastFailed = await prisma.backupRecord.findFirst({ where: { status: 'FAILED' }, orderBy: { startedAt: 'desc' } });
  const ageH = last ? (Date.now() - last.startedAt.getTime()) / 3600000 : null;
  if (!last || ageH > maxAge || (lastFailed && (!last || lastFailed.startedAt > last.startedAt))) {
    await alerts.raise({ dedupeKey: 'BACKUP_FAILURE:database', type: 'BACKUP_FAILURE', category: 'INFRASTRUCTURE', severity: 'HIGH', departmentCode: 'IT', link: '/it',
      title: 'Database backup missing or failed',
      message: last ? `Last successful backup ${ageH.toFixed(1)} h ago (limit ${maxAge} h).${lastFailed && lastFailed.startedAt > last.startedAt ? ' The latest backup attempt failed.' : ''}` : 'No successful backup has been recorded. Start the backup service: docker compose --profile backup up -d' });
  } else await alerts.resolve('BACKUP_FAILURE:database', 'Recent backup found');
}

async function evaluateOtherInfraAlerts() {
  const warn = Number(await settings.get('infra.diskWarnPct'));
  const assets = await prisma.itAsset.findMany({ where: { deletedAt: null, status: 'ACTIVE', diskUsedPct: { gte: warn } } });
  const keys = [];
  for (const a of assets) {
    const k = `DISK_SPACE:asset:${a.id}`; keys.push(k);
    await alerts.raise({ dedupeKey: k, type: 'DISK_SPACE', category: 'INFRASTRUCTURE', severity: Number(a.diskUsedPct) >= 95 ? 'CRITICAL' : 'MEDIUM', departmentCode: 'IT',
      entityType: 'itAsset', entityId: a.id, link: '/it', title: `Disk ${Number(a.diskUsedPct)}% used: ${a.name}`, message: `${a.hostname || a.assetTag} — threshold ${warn}%.` });
  }
  await alerts.reconcile(['DISK_SPACE'], keys);

  const lic = await prisma.softwareLicense.findMany({ where: { expiresOn: { lte: addDays(today(), 30) } } });
  const lk = [];
  for (const l of lic) {
    const k = `LICENSE_EXPIRY:license:${l.id}`; lk.push(k);
    const days = diffDays(l.expiresOn, today());
    await alerts.raise({ dedupeKey: k, type: 'LICENSE_EXPIRY', category: 'INFRASTRUCTURE', severity: days < 0 ? 'HIGH' : 'LOW', departmentCode: 'IT', entityType: 'softwareLicense', entityId: l.id,
      link: '/it', title: days < 0 ? `Licence expired: ${l.name}` : `Licence expires in ${days} days: ${l.name}`, message: `${l.vendor || ''} ${l.reference || ''}`.trim() || 'Renew or retire this licence.' });
  }
  await alerts.reconcile(['LICENSE_EXPIRY'], lk);
}

async function overview() {
  const [assets, byCategory, services, lastBackups, licenses, maintenanceDue, db] = await Promise.all([
    prisma.itAsset.count({ where: { deletedAt: null } }),
    prisma.itAsset.groupBy({ by: ['category', 'status'], where: { deletedAt: null }, _count: true }),
    prisma.appService.findMany({ include: { hostAsset: { select: { name: true } }, checks: { orderBy: { checkedAt: 'desc' }, take: 288 } }, orderBy: { name: 'asc' } }),
    prisma.backupRecord.findMany({ orderBy: { startedAt: 'desc' }, take: 10 }),
    prisma.softwareLicense.findMany({ orderBy: { expiresOn: 'asc' } }),
    prisma.maintenanceRecord.findMany({ where: { nextDueDate: { lte: addDays(today(), 30) } }, include: { asset: { select: { name: true } } }, orderBy: { nextDueDate: 'asc' } }),
    databaseInfo(),
  ]);
  return {
    assets, byCategory: byCategory.map((r) => ({ category: r.category, status: r.status, count: r._count })),
    services: services.map(({ checks, ...s }) => ({ ...s, uptimePct: checks.length ? +((checks.filter((c) => c.up).length / checks.length) * 100).toFixed(2) : null, avgLatencyMs: checks.length ? Math.round(checks.reduce((a, c) => a + (c.latencyMs || 0), 0) / checks.length) : null, checks: checks.length })),
    backups: lastBackups, licenses, maintenanceDue, database: db, host: hostInfo(),
  };
}

module.exports = { overview, databaseInfo, hostInfo, logTail, syncBackupsFromDisk, checkServices, evaluateInfraAlerts };
