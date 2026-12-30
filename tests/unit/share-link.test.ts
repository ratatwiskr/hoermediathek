import { describe, expect, it } from 'vitest';
import {
  buildShareHash,
  clampShareTitle,
  isShareablePageUrl,
  parseShareHash,
  SHARE_TITLE_MAX_LENGTH,
} from '../../src/core/share-link.js';

const ZDF_URL = 'https://www.zdf.de/video/serien/inspector-barnaby-104/die-last-der-luegen-100';
const KIKA_URL =
  'https://www.kika.de/filme/videos/audiodeskription/peterchens-mondfahrt-als-hoerfilm-100';

describe('share links', () => {
  it('accepts only HTTPS zdf.de and kika.de page URLs', () => {
    expect(isShareablePageUrl(ZDF_URL)).toBe(true);
    expect(isShareablePageUrl(KIKA_URL)).toBe(true);
    expect(isShareablePageUrl('https://zdf.de/video/foo-100')).toBe(true);
    expect(isShareablePageUrl('http://www.zdf.de/video/foo-100')).toBe(false);
    expect(isShareablePageUrl('https://www.zdfheute.de/sport/foo-100.html')).toBe(false);
    expect(isShareablePageUrl('https://evil.example/www.zdf.de/foo-100')).toBe(false);
    expect(isShareablePageUrl('https://www.zdf.de/')).toBe(false);
    expect(isShareablePageUrl('https://media.example/master.m3u8')).toBe(false);
    expect(isShareablePageUrl('not a url')).toBe(false);
  });

  it('builds and parses the hash format with seconds and a capped title', () => {
    const hash = buildShareHash({
      pageUrl: ZDF_URL,
      seconds: 372.9,
      title: 'Die Last der Lügen',
    });
    expect(hash).toBe(
      `#play=${encodeURIComponent(ZDF_URL)}&t=372&n=${encodeURIComponent('Die Last der Lügen')}`,
    );
    expect(parseShareHash(hash)).toEqual({
      status: 'ok',
      payload: { pageUrl: ZDF_URL, seconds: 372, title: 'Die Last der Lügen' },
    });

    const longTitle = 'T'.repeat(SHARE_TITLE_MAX_LENGTH + 20);
    const parsed = parseShareHash(buildShareHash({ pageUrl: KIKA_URL, seconds: 6, title: longTitle }));
    expect(parsed.status).toBe('ok');
    if (parsed.status === 'ok') {
      expect(parsed.payload.title).toHaveLength(SHARE_TITLE_MAX_LENGTH);
    }
    expect(clampShareTitle(longTitle)).toBe('T'.repeat(SHARE_TITLE_MAX_LENGTH));
  });

  it('treats n as plain text and keeps angle brackets as text', () => {
    const title = '<b>Hallo</b> & "Welt"';
    const parsed = parseShareHash(buildShareHash({ pageUrl: ZDF_URL, seconds: 6, title }));
    expect(parsed.status).toBe('ok');
    if (parsed.status === 'ok') {
      expect(parsed.payload.title).toBe(title);
    }
  });

  it('rejects broken or unsafe share links and ignores other hashes', () => {
    expect(parseShareHash('')).toEqual({ status: 'none' });
    expect(parseShareHash('#main')).toEqual({ status: 'none' });
    expect(parseShareHash('#play=http%3A%2F%2Fwww.zdf.de%2Fvideo%2Ffoo-100&t=6')).toEqual({
      status: 'invalid',
    });
    expect(parseShareHash('#play=https%3A%2F%2Fevil.example%2Ffoo&t=6')).toEqual({
      status: 'invalid',
    });
    expect(parseShareHash(`#play=${encodeURIComponent(ZDF_URL)}&t=abc`)).toEqual({
      status: 'invalid',
    });
    expect(parseShareHash(`#play=${encodeURIComponent(ZDF_URL)}&t=-5`)).toEqual({
      status: 'invalid',
    });
    expect(() => buildShareHash({ pageUrl: 'https://example.com/x', seconds: 1, title: 'x' })).toThrow();
  });

  it('defaults missing t to zero and missing n to an empty title', () => {
    const parsed = parseShareHash(`#play=${encodeURIComponent(ZDF_URL)}`);
    expect(parsed).toEqual({
      status: 'ok',
      payload: { pageUrl: ZDF_URL, seconds: 0, title: '' },
    });
  });
});
