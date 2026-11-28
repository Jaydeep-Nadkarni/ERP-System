'use strict';
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { prisma } = require('../config/prisma');
const { unauthorized, forbidden } = require('../utils/errors');

// Short in-memory cache so each request does not hit the DB for the user/session (30 s TTL).
const cache = new Map();
const TTL_MS = 30_000;
const invalidateUserCache = (userId) => {
  for (const [k, v] of cache) if (v.user.id === userId) cache.delete(k);
};

async function loadPrincipal(sessionId, userId) {
  const hit = cache.get(sessionId);
  if (hit && hit.expires > Date.now()) return hit;
  const session = await prisma.userSession.findUnique({ where: { id: sessionId } });
  if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: { include: { permissions: { include: { permission: true } } } }, department: true },
  });
  if (!user || user.status !== 'ACTIVE') return null;
  const principal = {
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      roleId: user.roleId,
      roleCode: user.role.code,
      roleName: user.role.name,
      departmentId: user.departmentId,
      departmentCode: user.department?.code || null,
      mustChangePassword: user.mustChangePassword,
      permissions: new Set(user.role.permissions.map((rp) => rp.permission.key)),
    },
    expires: Date.now() + TTL_MS,
  };
  cache.set(sessionId, principal);
  return principal;
}

function verifyToken(token) {
  try {
    return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

/** Requires a valid bearer token whose session is still active. */
async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.access_token;
    if (!token) throw unauthorized();
    const payload = verifyToken(token);
    if (!payload) throw unauthorized('Session expired. Please sign in again.');
    const principal = await loadPrincipal(payload.sid, Number(payload.sub));
    if (!principal) throw unauthorized('Session expired. Please sign in again.');
    req.user = principal.user;
    req.sessionId = payload.sid;
    next();
  } catch (e) {
    next(e);
  }
}

const hasPermission = (user, perm) => !!user && (user.permissions.has(perm) || user.roleCode === 'SUPER_ADMIN');

/** Require ALL listed permissions. */
const requirePermission = (...perms) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  const missing = perms.filter((p) => !hasPermission(req.user, p));
  if (missing.length) return next(forbidden(`Missing permission: ${missing.join(', ')}`));
  next();
};

/** Require ANY of the listed permissions. */
const requireAnyPermission = (...perms) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!perms.some((p) => hasPermission(req.user, p))) return next(forbidden(`Requires one of: ${perms.join(', ')}`));
  next();
};

module.exports = { authenticate, requirePermission, requireAnyPermission, hasPermission, verifyToken, loadPrincipal, invalidateUserCache };
