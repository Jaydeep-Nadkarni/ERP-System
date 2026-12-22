'use strict';
const { EventEmitter } = require('events');

/**
 * In-process domain event bus. Services publish after their transaction commits; the Socket.IO
 * layer forwards events to connected clients so dashboards refresh without polling.
 *   bus.emit('change', { topic: 'inventory', action: 'inward', id })
 *   bus.emit('notification', { userId, notification })
 *   bus.emit('alert', { alert })
 */
const bus = new EventEmitter();
bus.setMaxListeners(50);

const publishChange = (topic, action, payload = {}) => bus.emit('change', { topic, action, ...payload, at: new Date().toISOString() });

module.exports = { bus, publishChange };
