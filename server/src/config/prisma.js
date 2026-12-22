'use strict';
const { PrismaClient, Prisma } = require('@prisma/client');

const prisma = new PrismaClient({
  log: [{ level: 'warn', emit: 'event' }, { level: 'error', emit: 'event' }],
  transactionOptions: { maxWait: 10000, timeout: 60000 },
});

// Attach logger lazily to avoid a require cycle when scripts import prisma without the logger.
prisma.$on('warn', (e) => require('./logger').warn({ prisma: e }, 'prisma warning'));
prisma.$on('error', (e) => require('./logger').error({ prisma: e }, 'prisma error'));

module.exports = { prisma, Prisma };
