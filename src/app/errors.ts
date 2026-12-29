export type AppErrorCode =
  | 'HTTP'
  | 'TIMEOUT'
  | 'ABORT'
  | 'FORMAT'
  | 'NETWORK'
  | 'UNSUPPORTED'
  | 'UNAVAILABLE'
  | 'MANIFEST';

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status?: number;

  constructor(code: AppErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

/**
 * Convert any failure into a short message that is safe to show.
 * Messages never include stream URLs, page URLs, tokens, or response bodies.
 */
export function userMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  if (error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError') {
    return 'The request timed out or was cancelled.';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You are offline.';
  }
  return 'An unexpected error occurred. Try again.';
}
