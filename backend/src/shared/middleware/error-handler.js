import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';

function normalise(error) {
  if (error instanceof AppError) {
    return {
      status: error.status,
      code: error.code,
      message: error.message,
      details: error.details,
    };
  }
  if (error?.type === 'entity.parse.failed' || (error instanceof SyntaxError && 'body' in error)) {
    return {
      status: 400,
      code: 'INVALID_JSON',
      message: 'Request body is not valid JSON',
      details: undefined,
    };
  }
  if (error?.name === 'ZodError') {
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'The request contains invalid fields',
      details: error.issues,
    };
  }
  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'Unexpected server error',
    details: undefined,
  };
}

export function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    return next(error);
  }
  const shaped = normalise(error);
  if (shaped.status >= 500 && env.NODE_ENV !== 'test') {
    console.error(error);
  }
  const body = { error: { code: shaped.code, message: shaped.message } };
  if (shaped.details !== undefined) {
    body.error.details = shaped.details;
  }
  return response.status(shaped.status).json(body);
}
