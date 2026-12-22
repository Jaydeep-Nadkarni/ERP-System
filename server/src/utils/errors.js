'use strict';

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, details) => new AppError(400, 'BAD_REQUEST', message, details);
const validationError = (message, details) => new AppError(422, 'VALIDATION_ERROR', message, details);
const unauthorized = (message = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', message);
const forbidden = (message = 'You do not have permission to perform this action') => new AppError(403, 'FORBIDDEN', message);
const notFound = (what = 'Record') => new AppError(404, 'NOT_FOUND', `${what} not found`);
const conflict = (message, details) => new AppError(409, 'CONFLICT', message, details);

/** Wrap async route handlers so rejections reach the error middleware. */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { AppError, badRequest, validationError, unauthorized, forbidden, notFound, conflict, asyncHandler };
