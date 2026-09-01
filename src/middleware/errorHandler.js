const { ZodError } = require('zod');
const { sendError } = require('../utils/response.utils');

function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    const messages = err.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ');
    return sendError(res, 'Validation failed', messages, 400);
  }

  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors)
      .map((e) => e.message)
      .join(', ');
    return sendError(res, 'Validation failed', messages, 400);
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    const message =
      field === 'email'
        ? 'Email already in use'
        : `${field} already exists`;
    return sendError(res, 'Duplicate entry', message, 409);
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return sendError(res, 'Authentication failed', err.message, 401);
  }

  if (err.name === 'CastError') {
    return sendError(res, 'Invalid ID', err.message, 400);
  }

  if (err.statusCode) {
    return sendError(res, err.message, err.message, err.statusCode);
  }

  console.error('Unhandled error:', err);

  const message =
    process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message;

  return sendError(res, 'Internal server error', message, 500);
}

module.exports = errorHandler;
