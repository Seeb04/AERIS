import { READ_ONLY_ROLE } from '../../modules/administration/model.js';
import { AppError } from '../errors/app-error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function readOnlyDenied() {
  return new AppError('FORBIDDEN', 'Read-only accounts cannot make changes', 403);
}

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!request.user) {
      return next(new AppError('UNAUTHENTICATED', 'Authentication is required', 401));
    }
    if (request.user.role === READ_ONLY_ROLE) {
      // The viewer may pass any role guard for reads and none of them for writes.
      if (SAFE_METHODS.has(request.method)) {
        return next();
      }
      return next(readOnlyDenied());
    }
    if (!roles.includes(request.user.role)) {
      return next(
        new AppError('FORBIDDEN', 'You do not have permission to perform this action', 403),
      );
    }
    return next();
  };
}

// For authenticated self-service mutations that have no role guard of their own.
export function denyReadOnly(request, response, next) {
  if (request.user?.role === READ_ONLY_ROLE) {
    return next(readOnlyDenied());
  }
  return next();
}
