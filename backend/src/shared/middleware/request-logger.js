import { env } from '../../config/env.js';

export function requestLogger(request, response, next) {
  if (env.NODE_ENV === 'test') {
    return next();
  }
  const started = Date.now();
  response.on('finish', () => {
    const duration = Date.now() - started;
    console.log(
      `${request.method} ${request.originalUrl} ${response.statusCode} ${duration}ms`,
    );
  });
  return next();
}
