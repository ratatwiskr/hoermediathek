import { describe, expect, it } from 'vitest';
import { AppError, userMessage } from '../../src/app/errors.js';

describe('plain-language user messages', () => {
  it('maps adapter errors to short German sentences without URLs or tokens', () => {
    expect(userMessage(new AppError('HTTP', 'The service answered with HTTP 500.'))).toBe(
      'Das geht gerade nicht. Bitte nochmal versuchen.',
    );
    expect(userMessage(new AppError('NETWORK', 'Network or CORS error.'))).toBe(
      'Das geht gerade nicht. Bitte prüfe deine Verbindung und versuch es nochmal.',
    );
    expect(userMessage(new AppError('TIMEOUT', 'The request timed out.'))).toBe(
      'Das dauert gerade zu lange. Bitte nochmal versuchen.',
    );
    expect(userMessage(new AppError('FORMAT', 'Unexpected format.'))).toBe(
      'Die Antwort war unerwartet. Bitte nochmal versuchen.',
    );
    expect(userMessage(new AppError('MANIFEST', 'Blocked manifest.'))).toBe(
      'Der Stream geht gerade nicht. Bitte nochmal versuchen.',
    );
    expect(userMessage(new AppError('UNAVAILABLE', 'Not found.'))).toBe(
      'Das gibt es gerade nicht. Bitte nochmal versuchen.',
    );
    expect(
      userMessage(new AppError('NETWORK', 'https://secret.example/path?token=abc')),
    ).not.toMatch(/https?:|token=/i);
    expect(userMessage(new Error('unexpected https://secret.example'))).toBe(
      'Das geht gerade nicht. Bitte nochmal versuchen.',
    );
    expect(userMessage(null)).toBe('Das geht gerade nicht. Bitte nochmal versuchen.');
  });
});
