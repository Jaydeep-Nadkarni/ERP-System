'use strict';
const { prisma } = require('../config/prisma');
const { parsePaging, paged } = require('../utils/query');

async function list(userId, q) {
  const paging = parsePaging(q, { defaultPageSize: 30 });
  const where = { userId };
  if (q.unread === 'true') where.readAt = null;
  if (q.category) where.category = q.category;
  if (q.severity) where.severity = q.severity;
  const [rows, total, unread] = await prisma.$transaction([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: paging.skip, take: paging.take, include: { alert: { select: { id: true, status: true } } } }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  return { ...paged(rows, total, paging), unread };
}

const markRead = (userId, ids) => prisma.notification.updateMany({ where: { userId, id: { in: ids.map(Number) }, readAt: null }, data: { readAt: new Date() } });
const markAllRead = (userId) => prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });

const CATEGORIES = ['INVENTORY', 'PO', 'PRODUCTION', 'QUALITY', 'PURCHASE', 'INFRASTRUCTURE'];

async function getPreferences(userId) {
  const rows = await prisma.notificationPreference.findMany({ where: { userId } });
  return CATEGORIES.map((c) => rows.find((r) => r.category === c) || { category: c, muted: false, minSeverity: 'LOW', inApp: true, email: false });
}

async function savePreferences(userId, prefs) {
  for (const p of prefs) {
    if (!CATEGORIES.includes(p.category)) continue;
    await prisma.notificationPreference.upsert({
      where: { userId_category: { userId, category: p.category } },
      create: { userId, category: p.category, muted: !!p.muted, minSeverity: p.minSeverity || 'LOW', inApp: p.inApp !== false, email: !!p.email },
      update: { muted: !!p.muted, minSeverity: p.minSeverity || 'LOW', inApp: p.inApp !== false, email: !!p.email },
    });
  }
  return getPreferences(userId);
}

module.exports = { list, markRead, markAllRead, getPreferences, savePreferences, CATEGORIES };
