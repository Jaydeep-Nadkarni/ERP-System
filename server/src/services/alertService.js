'use strict';
/**
 * Central alert engine (BR-90..BR-92).
 *  - raise(): create or refresh the single open alert for a dedupe key (never duplicates)
 *  - resolve(): auto/manual resolution when the condition clears
 *  - reconcile(): for scan-based alert types, resolve every open alert whose key is no longer active
 * Notifications are created only when an alert is new or its severity escalates.
 */
const { prisma } = require('../config/prisma');
const logger = require('../config/logger');
const { bus } = require('../sockets/bus');
const { ALERT_CATEGORY_PERMISSION } = require('../config/permissions');

const SEVERITY_RANK = { INFO: 0, LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

async function recipientsFor(category) {
  const perm = ALERT_CATEGORY_PERMISSION[category];
  const users = await prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      OR: [
        { role: { code: 'SUPER_ADMIN' } },
        ...(perm ? [{ role: { permissions: { some: { permission: { key: perm } } } } }] : []),
      ],
    },
    select: { id: true, notificationPreferences: { where: { category } } },
  });
  return users;
}

async function notify(alert) {
  const users = await recipientsFor(alert.category);
  const rows = [];
  for (const u of users) {
    const pref = u.notificationPreferences[0];
    if (pref && (pref.muted || !pref.inApp)) continue;
    if (pref && SEVERITY_RANK[alert.severity] < SEVERITY_RANK[pref.minSeverity]) continue;
    rows.push({ userId: u.id, alertId: alert.id, category: alert.category, severity: alert.severity, title: alert.title, message: alert.message, link: alert.link });
  }
  if (!rows.length) return;
  await prisma.notification.createMany({ data: rows });
  for (const r of rows) bus.emit('notification', { userId: r.userId, notification: { ...r, createdAt: new Date() } });
}

/**
 * @param {object} a { dedupeKey, type, category, severity, title, message, entityType?, entityId?, departmentCode?, link?, data? }
 */
async function raise(a) {
  if (process.env.ERP_SILENT_ALERTS === 'true') return null; // bulk seeding: alerts are evaluated once at the end
  try {
    const existing = await prisma.alert.findFirst({ where: { dedupeKey: a.dedupeKey, status: { not: 'RESOLVED' } } });
    if (existing) {
      const escalated = SEVERITY_RANK[a.severity] > SEVERITY_RANK[existing.severity];
      const updated = await prisma.alert.update({
        where: { id: existing.id },
        data: {
          severity: a.severity, title: a.title, message: a.message, data: a.data ?? undefined, link: a.link ?? existing.link,
          type: a.type, lastSeenAt: new Date(), occurrences: { increment: 1 },
          // escalation re-opens an acknowledged alert
          ...(escalated ? { status: 'OPEN', acknowledgedAt: null, acknowledgedById: null } : {}),
        },
      });
      if (escalated) { await notify(updated); bus.emit('alert', { alert: updated, action: 'escalated' }); }
      return updated;
    }
    let created;
    try {
      created = await prisma.alert.create({
        data: {
          dedupeKey: a.dedupeKey, type: a.type, category: a.category, severity: a.severity, title: a.title, message: a.message,
          entityType: a.entityType ?? null, entityId: a.entityId !== undefined && a.entityId !== null ? String(a.entityId) : null,
          departmentCode: a.departmentCode ?? null, link: a.link ?? null, data: a.data ?? undefined,
        },
      });
    } catch (e) {
      // Partial unique index hit by a concurrent evaluation — the other writer won; nothing to do.
      if (e.code === 'P2002') return null;
      throw e;
    }
    await notify(created);
    bus.emit('alert', { alert: created, action: 'created' });
    return created;
  } catch (e) {
    logger.error({ err: e, dedupeKey: a.dedupeKey }, 'alert raise failed');
    return null;
  }
}

async function resolve(dedupeKey, note = 'Condition cleared', userId = null) {
  if (process.env.ERP_SILENT_ALERTS === 'true') return 0;
  const res = await prisma.alert.updateMany({
    where: { dedupeKey, status: { not: 'RESOLVED' } },
    data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById: userId, resolutionNote: note },
  });
  if (res.count) bus.emit('alert', { dedupeKey, action: 'resolved' });
  return res.count;
}

/** Resolve all open alerts of `types` whose dedupe key is not in `activeKeys`. */
async function reconcile(types, activeKeys) {
  const open = await prisma.alert.findMany({ where: { type: { in: types }, status: { not: 'RESOLVED' } }, select: { dedupeKey: true } });
  const active = new Set(activeKeys);
  for (const o of open) if (!active.has(o.dedupeKey)) await resolve(o.dedupeKey);
}

async function acknowledge(id, userId) {
  return prisma.alert.update({ where: { id: Number(id) }, data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date(), acknowledgedById: userId } });
}

async function manualResolve(id, userId, note) {
  return prisma.alert.update({ where: { id: Number(id) }, data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById: userId, resolutionNote: note || 'Resolved manually' } });
}

module.exports = { raise, resolve, reconcile, acknowledge, manualResolve, SEVERITY_RANK };
