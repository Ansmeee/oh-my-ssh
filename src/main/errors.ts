import { ErrorCodes, type ErrorCode } from '../shared/constants/errors';

export class AppError extends Error {
  readonly code: ErrorCode | string;
  readonly details?: unknown;

  constructor(code: ErrorCode | string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Error) {
    return new AppError(ErrorCodes.INTERNAL, error.message);
  }
  return new AppError(ErrorCodes.INTERNAL, '未知错误');
}
