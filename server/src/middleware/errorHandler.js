'use strict';
const { Prisma } = require('@prisma/client');
const logger = require('../config/logger');
const { AppError } = require('../utils/errors');

function mapPrismaError(err) {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const fields = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : err.meta?.target;
      return new AppError(409, 'DUPLICATE', `A record with the same ${fields || 'value'} already exists`, { fields });
    }
    if (err.code === 'P2025') return new AppError(404, 'NOT_FOUND', 'Record not found');
    if (err.code === 'P2003') return new AppError(409, 'REFERENCE_ERROR', 'This record is linked to other records or a referenced record does not exist');
  }
  if (err instanceof Prisma.PrismaClientValidationError) {
    return new AppError(400, 'BAD_REQUEST', 'Invalid data sent to the database layer');
  }
  return null;
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let e = err instanceof AppError ? err : mapPrismaError(err);
  if (!e && err?.type === 'entity.too.large') e = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request is too large');
  if (!e && err?.name === 'MulterError') e = new AppError(400, 'UPLOAD_ERROR', err.message);
  if (!e) {
    logger.error({ err, url: req.originalUrl, user: req.user?.username }, 'Unhandled error');
    e = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. The error has been logged.');
  } else if (e.status >= 500) {
    logger.error({ err, url: req.originalUrl }, e.message);
  }
  res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details } });
}

const notFoundHandler = (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.originalUrl}` } });

module.exports = { errorHandler, notFoundHandler };
