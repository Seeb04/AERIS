import { notFound as notFoundError } from '../errors/app-error.js';

export function notFound(request, response, next) {
  next(notFoundError(request.originalUrl));
}
