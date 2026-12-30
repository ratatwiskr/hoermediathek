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
 * Convert any failure into a short, plain-language message that is safe to show.
 * Messages never include stream URLs, page URLs, tokens, or response bodies.
 */
export function userMessage(error: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Du bist offline. Bitte prüfe deine Internetverbindung.';
  }
  if (error instanceof AppError) {
    switch (error.code) {
      case 'TIMEOUT':
        return 'Das dauert gerade zu lange. Bitte nochmal versuchen.';
      case 'NETWORK':
        return 'Das geht gerade nicht. Bitte prüfe deine Verbindung und versuch es nochmal.';
      case 'UNAVAILABLE':
        return 'Das gibt es gerade nicht. Bitte nochmal versuchen.';
      case 'FORMAT':
        return 'Die Antwort war unerwartet. Bitte nochmal versuchen.';
      case 'MANIFEST':
        return 'Der Stream geht gerade nicht. Bitte nochmal versuchen.';
      case 'ABORT':
        return 'Abgebrochen.';
      case 'HTTP':
      case 'UNSUPPORTED':
      default:
        return 'Das geht gerade nicht. Bitte nochmal versuchen.';
    }
  }
  if (error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError') {
    return 'Abgebrochen.';
  }
  return 'Das geht gerade nicht. Bitte nochmal versuchen.';
}
