'use strict';

/**
 * @fileoverview Global error handling middleware for Express.
 * Catches errors propagated via next(err) and returns structured JSON responses.
 * Handles ValidationError, SQLite errors, JWT errors, and generic errors distinctly.
 * @module middleware/errorHandler
 */

/**
 * Determines the appropriate HTTP status code for a given error.
 *
 * @param {Error} err - The error object to classify.
 * @returns {number} HTTP status code.
 */
function resolveStatusCode(err) {
  // Explicit status code set on error object (validate HTTP range)
  const explicit = err.statusCode ?? err.status;
  if (Number.isInteger(explicit) && explicit >= 400 && explicit <= 599) return explicit;

  // JWT errors
  if (err.name === 'TokenExpiredError' || err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
    return 401;
  }

  // Validation errors
  if (err.name === 'ValidationError') return 422;

  // SQLite unique constraint violation
  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || (err.message && err.message.includes('UNIQUE constraint'))) {
    return 409;
  }

  // SQLite foreign key violation
  if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY' || (err.message && err.message.includes('FOREIGN KEY'))) {
    return 400;
  }

  // Other SQLite errors
  if (err.code && err.code.startsWith('SQLITE_')) {
    return 500;
  }

  // Multer errors
  if (err.code === 'LIMIT_FILE_SIZE') return 413;
  if (['LIMIT_UNEXPECTED_FILE', 'LIMIT_FILE_COUNT', 'LIMIT_PART_COUNT', 'LIMIT_FIELD_KEY', 'LIMIT_FIELD_VALUE', 'LIMIT_FIELD_COUNT', 'LIMIT_FIELD_SIZE'].includes(err.code)) return 400;

  return 500;
}

/**
 * Builds a user-facing error message that is safe to expose.
 * Sensitive SQLite internals are masked in production.
 *
 * @param {Error}  err  - The error object.
 * @param {number} status - Resolved HTTP status code.
 * @returns {string} User-safe error message.
 */
function resolveMessage(err, status) {
  // JWT messages
  if (err.name === 'TokenExpiredError')    return 'Session expired. Please log in again.';
  if (err.name === 'JsonWebTokenError')    return 'Invalid authentication token.';
  if (err.name === 'NotBeforeError')       return 'Token not yet active.';

  // Validation message (pass through from route)
  if (err.name === 'ValidationError')     return err.message;

  // Multer
  if (err.code === 'LIMIT_FILE_SIZE')         return 'Uploaded file exceeds the permitted size limit.';
  if (err.code === 'LIMIT_UNEXPECTED_FILE')   return 'Unexpected file field in upload request.';
  if (['LIMIT_FILE_COUNT', 'LIMIT_PART_COUNT', 'LIMIT_FIELD_KEY', 'LIMIT_FIELD_VALUE', 'LIMIT_FIELD_COUNT', 'LIMIT_FIELD_SIZE'].includes(err.code)) {
    return 'Upload request exceeds permitted multipart limits.';
  }

  // SQLite unique constraint – expose safe message
  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || (err.message && err.message.includes('UNIQUE constraint'))) {
    return 'A record with this value already exists (duplicate entry).';
  }

  // SQLite foreign key
  if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY' || (err.message && err.message.includes('FOREIGN KEY'))) {
    return 'Referenced record does not exist or cannot be deleted due to related data.';
  }

  // Generic – mask 500s in production, expose in development
  if (status >= 500 && process.env.NODE_ENV === 'production') {
    return 'An internal server error occurred. Please try again later.';
  }

  return err.message || 'Unknown error.';
}

/**
 * Express global error handler middleware.
 * Must be registered LAST in the middleware chain (after all routes).
 *
 * @param {Error}                          err  - Error propagated via next(err).
 * @param {import('express').Request}      req  - Express request object.
 * @param {import('express').Response}     res  - Express response object.
 * @param {import('express').NextFunction} next - Express next function (unused but required by Express signature).
 * @returns {void}
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const status  = resolveStatusCode(err);
  const message = resolveMessage(err, status);

  // Always log full error server-side without query strings that may contain PHI/search terms
  const logLevel = status >= 500 ? 'error' : 'warn';
  console[logLevel](`[ErrorHandler] ${req.method} ${req.path} → ${status}: ${err.message}`);

  if (status >= 500 && err.stack) {
    console.error(err.stack);
  }

  // Build response body
  const body = {
    status:  'error',
    code:    status,
    message,
  };

  // Include stack trace in development for debugging
  if (process.env.NODE_ENV === 'development' && err.stack) {
    body.stack = err.stack;
  }

  return res.status(status).json(body);
}

/**
 * Creates a typed validation error that will be caught by the global handler
 * and returned as HTTP 422 Unprocessable Entity.
 *
 * @param {string} message - Human-readable validation message.
 * @returns {Error} Error with name 'ValidationError' and statusCode 422.
 */
function createValidationError(message) {
  const err = new Error(message);
  err.name = 'ValidationError';
  err.statusCode = 422;
  return err;
}

/**
 * Creates a not-found error (HTTP 404).
 *
 * @param {string} message - Human-readable message.
 * @returns {Error} Error with statusCode 404.
 */
function createNotFoundError(message) {
  const err = new Error(message);
  err.statusCode = 404;
  return err;
}

/**
 * Creates a forbidden error (HTTP 403).
 *
 * @param {string} message - Human-readable message.
 * @returns {Error} Error with statusCode 403.
 */
function createForbiddenError(message) {
  const err = new Error(message);
  err.statusCode = 403;
  return err;
}

/**
 * Generic typed HTTP error helper.
 * @param {number} statusCode
 * @param {string} message
 * @returns {Error}
 */
function createError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

module.exports = {
  errorHandler,
  createValidationError,
  createNotFoundError,
  createForbiddenError,
  createError,
};
