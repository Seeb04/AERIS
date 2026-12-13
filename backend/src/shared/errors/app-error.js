export class AppError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function notFound(path) {
  return new AppError('NOT_FOUND', `Route ${path} was not found`, 404);
}
