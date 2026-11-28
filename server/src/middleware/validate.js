'use strict';
const { validationError } = require('../utils/errors');

/**
 * Validate req[part] with a Zod schema; replaces it with the parsed (coerced) value.
 * Usage: router.post('/', validate(schema), handler) or validate(schema, 'query').
 */
const validate = (schema, part = 'body') => (req, _res, next) => {
  const result = schema.safeParse(req[part] ?? {});
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return next(validationError('Please correct the highlighted fields', details));
  }
  if (part === 'query') {
    // Express 4 query object is mutable; keep a parsed copy too.
    req.validQuery = result.data;
  } else {
    req[part] = result.data;
  }
  next();
};

module.exports = { validate };
