/**
 * Typed errors thrown by services and mapped to HTTP-like codes by the Router.
 *
 * Never throw plain `new Error(...)` from services — use one of these so the
 * client receives a machine-readable `error.code`.
 */

function AppError(code, message, details) {
  const err = new Error(message || code);
  err.name = 'AppError';
  err.code = code || ERROR_CODES.INTERNAL_ERROR;
  err.details = details || null;
  err.isAppError = true;
  return err;
}

function ValidationError(message, fields) {
  return AppError(ERROR_CODES.VALIDATION_ERROR, message || 'Validation failed', {
    fields: fields || {},
  });
}

function PermissionError(resource, action) {
  return AppError(
    ERROR_CODES.PERMISSION_DENIED,
    'You do not have permission to perform this action.',
    { resource: resource || null, action: action || null }
  );
}

function AuthError(message) {
  return AppError(ERROR_CODES.UNAUTHENTICATED, message || 'Not authenticated.');
}

function NotFoundError(entity, id) {
  return AppError(ERROR_CODES.NOT_FOUND, (entity || 'Record') + ' not found.', {
    entity: entity || null,
    id: id || null,
  });
}

function ConflictError(message, details) {
  return AppError(ERROR_CODES.CONFLICT, message || 'Conflict.', details || null);
}

function StateTransitionError(from, to, entity) {
  return AppError(
    ERROR_CODES.INVALID_STATE_TRANSITION,
    'Cannot transition ' + (entity || 'record') + ' from ' + from + ' to ' + to + '.',
    { from: from, to: to, entity: entity || null }
  );
}

function LockTimeoutError() {
  return AppError(
    ERROR_CODES.LOCK_TIMEOUT,
    'The system is busy. Please retry in a moment.'
  );
}
