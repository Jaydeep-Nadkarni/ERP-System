'use strict';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const { unauthorized, badRequest } = require('../utils/errors');
const { invalidateUserCache } = require('../middleware/auth');

const BCRYPT_COST = 12;
let DUMMY_HASH = null;
const hashPassword = (pw) => bcrypt.hash(pw, BCRYPT_COST);

const parseDurationMs = (s) => {
  const m = /^(\d+)\s*([smhd])$/.exec(String(s).trim());
  if (!m) return 12 * 3600 * 1000;
  return Number(m[1]) * { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]];
};

/** Password policy: ≥ 8 chars, at least one letter and one digit. */
function assertStrongPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    throw badRequest('Password must be at least 8 characters and contain letters and numbers');
  }
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    role: { id: user.role.id, code: user.role.code, name: user.role.name },
    department: user.department ? { id: user.department.id, code: user.department.code, name: user.department.name } : null,
    permissions: user.role.code === 'SUPER_ADMIN' ? ['*'] : user.role.permissions.map((rp) => rp.permission.key),
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    preferences: user.preferences || {},
  };
}

/** Personal display preferences (dashboard layout, density, Ask AI button …) — merged, never contains secrets. */
async function savePreferences(userId, patch) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { preferences: true } });
  const next = { ...(user?.preferences || {}), ...patch };
  if (JSON.stringify(next).length > 20000) throw badRequest('Preferences are too large');
  await prisma.user.update({ where: { id: userId }, data: { preferences: next } });
  return next;
}

const userInclude = { role: { include: { permissions: { include: { permission: true } } } }, department: true };

async function login({ username, password }, meta) {
  const user = await prisma.user.findUnique({ where: { username: String(username || '').trim().toLowerCase() }, include: userInclude });
  // Constant-ish time: always run a bcrypt compare.
  DUMMY_HASH = DUMMY_HASH || bcrypt.hashSync('not-a-real-password', BCRYPT_COST);
  const ok = await bcrypt.compare(String(password || ''), user?.passwordHash || DUMMY_HASH);
  if (!user || !ok || user.status !== 'ACTIVE') {
    await audit(null, { ip: meta.ip }, { action: 'LOGIN_FAILED', entity: 'user', entityId: user?.id, module: 'auth', after: { username } });
    throw unauthorized('Invalid username or password');
  }
  return startSession(user, meta, 'password');
}

/** Opens a session for a user whose identity has just been proven (password or fingerprint). */
async function startSession(user, meta, method) {
  const ttl = parseDurationMs(env.JWT_EXPIRES_IN);
  const session = await prisma.userSession.create({
    data: { userId: user.id, userAgent: meta.userAgent?.slice(0, 250), ipAddress: meta.ip, expiresAt: new Date(Date.now() + ttl) },
  });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(null, { user, ip: meta.ip }, { action: 'LOGIN', entity: 'user', entityId: user.id, module: 'auth', after: { method } });
  const token = jwt.sign({ sub: String(user.id), sid: session.id }, env.JWT_SECRET, { algorithm: 'HS256', expiresIn: Math.floor(ttl / 1000) });
  return { token, expiresAt: session.expiresAt, user: publicUser(user) };
}

async function logout(sessionId, ctx) {
  await prisma.userSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  invalidateUserCache(ctx.user.id);
  await audit(null, ctx, { action: 'LOGOUT', entity: 'user', entityId: ctx.user.id, module: 'auth' });
}

async function me(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: userInclude });
  return publicUser(user);
}

/** `keepCredentialId`: the fingerprint sign-in of the device used for the change stays; all others are removed. */
async function changePassword(ctx, { currentPassword, newPassword, keepCredentialId }, currentSessionId) {
  const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
  if (!(await bcrypt.compare(String(currentPassword || ''), user.passwordHash))) throw badRequest('Current password is incorrect');
  assertStrongPassword(newPassword);
  if (currentPassword === newPassword) throw badRequest('New password must be different from the current password');
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false, passwordChangedAt: new Date() } });
    // Revoke every other session — stolen tokens stop working.
    await tx.userSession.updateMany({ where: { userId: user.id, revokedAt: null, NOT: { id: currentSessionId } }, data: { revokedAt: new Date() } });
    await tx.userCredential.deleteMany({ where: { userId: user.id, ...(keepCredentialId ? { NOT: { credentialId: keepCredentialId } } : {}) } });
    await audit(tx, ctx, { action: 'PASSWORD_CHANGE', entity: 'user', entityId: user.id, module: 'auth' });
  });
  invalidateUserCache(user.id);
}

module.exports = { login, startSession, logout, me, changePassword, savePreferences, hashPassword, assertStrongPassword, publicUser, userInclude };
