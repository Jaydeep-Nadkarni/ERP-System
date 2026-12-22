'use strict';
const router = require('express').Router();
const { prisma } = require('../config/prisma');
const { PERMISSIONS } = require('../config/permissions');
const settings = require('../services/settingsService');
const { hashPassword, assertStrongPassword } = require('../services/authService');
const { audit } = require('../services/auditService');
const { requirePermission, invalidateUserCache } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z } = require('zod');
const { asyncHandler, conflict, notFound, badRequest } = require('../utils/errors');
const { parsePaging, paged } = require('../utils/query');
const { exportIfRequested, exportQuery, ctxOf } = require('./helpers');

const userSelect = { id: true, username: true, fullName: true, email: true, status: true, mustChangePassword: true, lastLoginAt: true, createdAt: true, role: { select: { id: true, code: true, name: true } }, department: { select: { id: true, code: true, name: true } } };

// ───── users ─────
router.get('/users', requirePermission('admin.users'), asyncHandler(async (_req, res) => res.json(await prisma.user.findMany({ select: userSelect, orderBy: { username: 'asc' } }))));
router.post('/users', requirePermission('admin.users'), validate(z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,50}$/, '3–50 characters: letters, numbers, dot, dash, underscore'), fullName: z.string().trim().min(2).max(120),
  email: z.preprocess((v) => (v === '' ? null : v), z.string().email().nullable()).optional(), roleId: z.coerce.number().int(), departmentId: z.coerce.number().int().nullable().optional(), password: z.string().min(8),
})), asyncHandler(async (req, res) => {
  assertStrongPassword(req.body.password);
  const role = await prisma.role.findUnique({ where: { id: req.body.roleId } });
  if (!role) throw notFound('Role');
  if (role.code === 'SUPER_ADMIN' && req.user.roleCode !== 'SUPER_ADMIN') throw conflict('Only a Super Admin can create Super Admin users');
  const { password, ...data } = req.body;
  const u = await prisma.user.create({ data: { ...data, passwordHash: await hashPassword(password), mustChangePassword: true }, select: userSelect });
  await audit(null, ctxOf(req), { action: 'CREATE', entity: 'user', entityId: u.id, module: 'admin', after: u });
  res.status(201).json(u);
}));
router.patch('/users/:id', requirePermission('admin.users'), validate(z.object({
  fullName: z.string().trim().min(2).max(120).optional(), email: z.preprocess((v) => (v === '' ? null : v), z.string().email().nullable()).optional(),
  roleId: z.coerce.number().int().optional(), departmentId: z.coerce.number().int().nullable().optional(), status: z.enum(['ACTIVE', 'DISABLED']).optional(),
})), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const before = await prisma.user.findUnique({ where: { id }, select: userSelect });
  if (!before) throw notFound('User');
  if (id === req.user.id && (req.body.status === 'DISABLED' || (req.body.roleId && req.body.roleId !== before.role.id))) throw conflict('You cannot disable yourself or change your own role');
  if (req.body.roleId) {
    const role = await prisma.role.findUnique({ where: { id: req.body.roleId } });
    if (role?.code === 'SUPER_ADMIN' && req.user.roleCode !== 'SUPER_ADMIN') throw conflict('Only a Super Admin can grant Super Admin');
  }
  if (before.role.code === 'SUPER_ADMIN' && req.user.roleCode !== 'SUPER_ADMIN') throw conflict('Only a Super Admin can modify a Super Admin');
  const u = await prisma.user.update({ where: { id }, data: req.body, select: userSelect });
  if (req.body.status === 'DISABLED') {
    await prisma.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await prisma.userCredential.deleteMany({ where: { userId: id } });
  }
  invalidateUserCache(id);
  await audit(null, ctxOf(req), { action: 'UPDATE', entity: 'user', entityId: id, module: 'admin', before, after: u });
  res.json(u);
}));
router.post('/users/:id/reset-password', requirePermission('admin.users'), validate(z.object({ password: z.string().min(8) })), asyncHandler(async (req, res) => {
  assertStrongPassword(req.body.password);
  const id = Number(req.params.id);
  const target = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!target) throw notFound('User');
  if (target.role.code === 'SUPER_ADMIN' && req.user.roleCode !== 'SUPER_ADMIN') throw conflict('Only a Super Admin can reset a Super Admin password');
  await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(req.body.password), mustChangePassword: true, passwordChangedAt: new Date() } });
  await prisma.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  await prisma.userCredential.deleteMany({ where: { userId: id } }); // fingerprint sign-in must be set up again
  invalidateUserCache(id);
  await audit(null, ctxOf(req), { action: 'RESET_PASSWORD', entity: 'user', entityId: id, module: 'admin' });
  res.json({ ok: true });
}));

// ───── roles & permissions ─────
router.get('/permissions', requirePermission('admin.roles'), (_req, res) => res.json(Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description, module: key.split('.')[0] }))));
router.get('/roles', requirePermission('admin.users'), asyncHandler(async (_req, res) => {
  const roles = await prisma.role.findMany({ include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } }, orderBy: { id: 'asc' } });
  res.json(roles.map((r) => ({ ...r, permissions: r.permissions.map((p) => p.permission.key) })));
}));
router.post('/roles', requirePermission('admin.roles'), validate(z.object({ code: z.string().regex(/^[A-Z0-9_]{3,50}$/), name: z.string().min(2), description: z.string().optional(), permissions: z.array(z.string()).default([]) })), asyncHandler(async (req, res) => {
  const perms = await prisma.permission.findMany({ where: { key: { in: req.body.permissions } } });
  const r = await prisma.role.create({ data: { code: req.body.code, name: req.body.name, description: req.body.description, permissions: { create: perms.map((p) => ({ permissionId: p.id })) } } });
  await audit(null, ctxOf(req), { action: 'CREATE', entity: 'role', entityId: r.id, module: 'admin', after: { ...r, permissions: req.body.permissions } });
  res.status(201).json(r);
}));
router.put('/roles/:id/permissions', requirePermission('admin.roles'), validate(z.object({ permissions: z.array(z.string()) })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const role = await prisma.role.findUnique({ where: { id }, include: { permissions: { include: { permission: true } } } });
  if (!role) throw notFound('Role');
  if (role.code === 'SUPER_ADMIN') throw badRequest('Super Admin always has every permission');
  const perms = await prisma.permission.findMany({ where: { key: { in: req.body.permissions } } });
  await prisma.$transaction([prisma.rolePermission.deleteMany({ where: { roleId: id } }), prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: id, permissionId: p.id })) })]);
  const users = await prisma.user.findMany({ where: { roleId: id }, select: { id: true } });
  users.forEach((u) => invalidateUserCache(u.id));
  await audit(null, ctxOf(req), { action: 'UPDATE_PERMISSIONS', entity: 'role', entityId: id, module: 'admin', before: { permissions: role.permissions.map((p) => p.permission.key) }, after: { permissions: perms.map((p) => p.key) } });
  res.json({ ok: true, count: perms.length });
}));

// ───── settings ─────
router.get('/settings', requirePermission('admin.settings'), asyncHandler(async (_req, res) => res.json(await settings.list())));
router.put('/settings/:key', requirePermission('admin.settings'), asyncHandler(async (req, res) => {
  const before = await settings.get(req.params.key);
  await settings.set(req.params.key, req.body.value, req.user.id);
  await audit(null, ctxOf(req), { action: 'UPDATE_SETTING', entity: 'systemSetting', entityId: req.params.key, module: 'admin', before: { value: before }, after: { value: req.body.value } });
  res.json(await settings.list());
}));

// ───── audit trail ─────
router.get('/audit', requirePermission('audit.view'), asyncHandler(async (req, res) => {
  const q = exportQuery(req);
  const paging = parsePaging(q);
  const where = {};
  if (q.entity) where.entity = q.entity;
  if (q.entityId) where.entityId = String(q.entityId);
  if (q.userId) where.userId = Number(q.userId);
  if (q.action) where.action = q.action;
  if (q.module) where.module = q.module;
  if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59Z`) } : {}) };
  // HR records in the audit trail are only visible with hr.salary.view
  if (!req.user.permissions.has('hr.salary.view') && req.user.roleCode !== 'SUPER_ADMIN') where.NOT = { module: 'hr' };
  const [rows, total] = await prisma.$transaction([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: paging.skip, take: paging.take, include: { user: { select: { username: true, fullName: true } } } }),
    prisma.auditLog.count({ where }),
  ]);
  if (await exportIfRequested(req, res, rows.map((r) => ({ at: r.createdAt, user: r.user?.username, action: r.action, entity: r.entity, entityId: r.entityId, module: r.module, reason: r.reason, before: JSON.stringify(r.before), after: JSON.stringify(r.after) })), { name: 'Audit trail' })) return;
  res.json(paged(rows, total, paging));
}));

module.exports = router;
