'use strict';
const { Server } = require('socket.io');
const env = require('../config/env');
const logger = require('../config/logger');
const { verifyToken, loadPrincipal, hasPermission } = require('../middleware/auth');
const { ALERT_CATEGORY_PERMISSION } = require('../config/permissions');
const { bus } = require('./bus');

/** Which permission a client needs to receive change events for a topic. */
const TOPIC_PERMISSION = {
  inventory: 'inventory.view', po: 'po.view', dispatch: 'dispatch.view', production: 'production.view', quality: 'quality.view',
  purchase: 'purchase.view', import: 'import.run',
};

function attach(httpServer) {
  const io = new Server(httpServer, { cors: { origin: env.corsOrigins, credentials: true }, path: '/socket.io' });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const payload = token && verifyToken(token);
      const principal = payload && (await loadPrincipal(payload.sid, Number(payload.sub)));
      if (!principal) return next(new Error('unauthorized'));
      socket.user = principal.user;
      next();
    } catch (e) {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const u = socket.user;
    socket.join(`user:${u.id}`);
    for (const [topic, perm] of Object.entries(TOPIC_PERMISSION)) if (hasPermission(u, perm)) socket.join(`topic:${topic}`);
    for (const [cat, perm] of Object.entries(ALERT_CATEGORY_PERMISSION)) if (hasPermission(u, perm)) socket.join(`alerts:${cat}`);
    if (u.departmentCode) socket.join(`dept:${u.departmentCode}`);
  });

  bus.on('change', (evt) => io.to(`topic:${evt.topic}`).emit('change', evt));
  bus.on('notification', ({ userId, notification }) => io.to(`user:${userId}`).emit('notification', notification));
  bus.on('alert', ({ alert, action, dedupeKey }) => {
    if (alert) io.to(`alerts:${alert.category}`).emit('alert', { action, alert: { id: alert.id, title: alert.title, severity: alert.severity, category: alert.category } });
    else io.emit('alert', { action, dedupeKey });
  });

  logger.info('socket.io attached');
  return io;
}

module.exports = { attach };
