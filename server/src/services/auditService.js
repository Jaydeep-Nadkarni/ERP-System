'use strict';
const { prisma } = require('../config/prisma');

/** JSON-safe copy (Decimal → string, BigInt → string, Date → ISO). Strips password hashes. */
function sanitize(obj) {
  if (obj === null || obj === undefined) return null;
  return JSON.parse(JSON.stringify(obj, (k, v) => {
    if (k === 'passwordHash') return undefined;
    if (typeof v === 'bigint') return v.toString();
    return v;
  }));
}

/** Only keep changed keys when both before and after are present (keeps the trail readable). */
function diff(before, after) {
  if (!before || !after) return { before: sanitize(before), after: sanitize(after) };
  const b = sanitize(before);
  const a = sanitize(after);
  const bOut = {};
  const aOut = {};
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (['updatedAt', 'createdAt'].includes(key)) continue;
    if (JSON.stringify(b[key]) !== JSON.stringify(a[key])) {
      bOut[key] = b[key];
      aOut[key] = a[key];
    }
  }
  return { before: bOut, after: aOut };
}

/**
 * Write an audit entry. Pass the transaction client `tx` so the audit row commits atomically with
 * the change it describes.
 * @param {object} ctx  { user, ip } from req
 */
async function audit(tx, ctx, { action, entity, entityId, module, before, after, reason }) {
  const d = diff(before, after);
  return (tx || prisma).auditLog.create({
    data: {
      userId: ctx?.user?.id ?? null,
      ipAddress: ctx?.ip ?? null,
      action,
      entity,
      entityId: entityId !== undefined && entityId !== null ? String(entityId) : null,
      module: module || null,
      before: d.before ?? undefined,
      after: d.after ?? undefined,
      reason: reason || null,
    },
  });
}

const ctxOf = (req) => ({ user: req.user, ip: req.ip });

module.exports = { audit, ctxOf, sanitize };
