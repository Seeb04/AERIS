import { AppError } from '../errors/app-error.js';

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!request.user) {
      return next(new AppError('UNAUTHENTICATED', 'Authentication is required', 401));
    }
    if (!roles.includes(request.user.role)) {
      return next(
        new AppError('FORBIDDEN', 'You do not have permission to perform this action', 403),
      );
    }
    return next();
  };
}
