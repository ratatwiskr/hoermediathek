import { describe, expect, it } from 'vitest';
import { AD_EVIDENCE, AD_STATUS } from '../../src/core/ad-status.js';
import { parseMvwItem } from '../../src/core/mediathekview.js';
import {
  DEFAULT_AD_SEARCH_TERMS,
  MVW_PAGE_SIZE,
  resolveKika,
  resolveMvwItem,
  resolvePastedUrl,
  resolveZdf,
  searchMediathekPage,
  searchMediathekView,
} from '../../src/app/adapters.js';
import { AppError } from '../../src/app/errors.js';
import { readFixtureJson, readFixtureText } from './fixture.js';

type MockFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const asFetch = (mock: MockFetch): typeof fetch => mock as unknown as typeof fetch;

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function textResponse(text: string, status = 200): Response {
  return new Response(text, {
    status,
    headers: { 'content-type': 'application/vnd.apple.mpegurl' },
  });
}

const zdfFixture = readFixtureJson<any>('zdf/futura-die-last-der-luegen-2026-12-29.json');
const kikaChannelFixture = readFixtureJson<any>('kika/ackley-videos-mit-hoerfassung-2026-12-29.json');
const kikaAssetsFixture = readFixtureJson<any>('kika/assets-peterchens-mondfahrt-2026-12-29.json');
const mvwFixture = readFixtureJson<any>('mediathekview/query-ad-and-standard-2026-12-29.json');
const zdfMainManifest = readFixtureText('zdf/hls/master-main-2026-12-29.m3u8');
const kikaAdManifest = readFixtureText('kika/hls/master-ad-hoerfassung-2026-12-29.m3u8');
const characteristicsManifest = readFixtureText('hls/master-characteristics-2026-12-29.m3u8');

const zdfPublicUrl =
  'https://www.zdf.de/video/serien/inspector-barnaby-104/die-last-der-luegen-100';

describe('MediathekViewWeb search adapter', () => {
  it('uses the three AD terms when the input is empty and keeps results unverified', async () => {
    let body: any = null;
    let contentType: string | null = null;
    const fetchImpl = asFetch(async (_input, init) => {
      body = JSON.parse(String(init?.body));
      contentType = new Headers(init?.headers).get('content-type');
      return jsonResponse(mvwFixture);
    });
    const items = await searchMediathekView('', {
      sources: ['zdf', 'kika'],
      deps: { fetchImpl },
    });
    expect(body.queries.slice(0, 3)).toEqual(
      DEFAULT_AD_SEARCH_TERMS.map((term) => ({ fields: ['topic', 'title'], query: term })),
    );
    expect(body.queries.slice(3)).toEqual([
      { fields: ['channel'], query: 'ZDF' },
      { fields: ['channel'], query: 'KiKA' },
    ]);
    expect(contentType).toBe('text/plain;charset=UTF-8');
    expect(items).toHaveLength(3);
    expect(items.every((item) => item.adStatus === AD_STATUS.UNVERIFIED)).toBe(true);
  });

  it('fetches 30 items per page with offset and reports more pages before client filtering', async () => {
    const rawResults = Array.from({ length: MVW_PAGE_SIZE }, (_, index) => ({
      channel: index === 0 ? 'ARD' : 'ZDF',
      topic: `Reihe ${index}`,
      title: `Titel ${index}`,
      duration: 300,
      url_website: `https://www.zdf.de/video/titel-${index}-100`,
      url_video: `https://media.example/titel-${index}.mp4`,
      id: `id-${index}`,
    }));
    const bodies: any[] = [];
    const fetchImpl = asFetch(async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return jsonResponse({ result: { results: rawResults } });
    });
    const page = await searchMediathekPage('Test', {
      offset: 30,
      size: 30,
      sources: ['zdf', 'kika'],
      deps: { fetchImpl },
    });
    expect(bodies[0].size).toBe(30);
    expect(bodies[0].offset).toBe(30);
    expect(bodies[0].queries[0]).toEqual({ fields: ['topic', 'title'], query: 'Test' });
    expect(page.rawCount).toBe(30);
    expect(page.hasMore).toBe(true);
    expect(page.items).toHaveLength(29);

    const short = await searchMediathekPage('Test', {
      deps: { fetchImpl: asFetch(async () => jsonResponse(mvwFixture)) },
    });
    expect(short.rawCount).toBe(3);
    expect(short.hasMore).toBe(false);
    expect(short.items).toHaveLength(3);
  });

  it('reports HTTP errors, malformed JSON, unexpected shapes and missing sources', async () => {
    await expect(
      searchMediathekView('Test', {
        deps: { fetchImpl: asFetch(async () => jsonResponse({}, 500)) },
      }),
    ).rejects.toMatchObject({ code: 'HTTP', status: 500, message: 'The service answered with HTTP 500.' });

    await expect(
      searchMediathekView('Test', {
        deps: { fetchImpl: asFetch(async () => new Response('{bad', { status: 200 })) },
      }),
    ).rejects.toMatchObject({ code: 'FORMAT' });

    await expect(
      searchMediathekView('Test', {
        deps: { fetchImpl: asFetch(async () => jsonResponse({ result: {} })) },
      }),
    ).rejects.toMatchObject({ code: 'FORMAT' });

    await expect(
      searchMediathekView('Test', { sources: [], deps: { fetchImpl: asFetch(async () => jsonResponse({})) } }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED' });
  });
});

describe('ZDF resolution adapter', () => {
  it('resolves a ZDF page through Futura and records class evidence', async () => {
    const fixture = structuredClone(zdfFixture);
    fixture.document.formitaeten = fixture.document.formitaeten.map((format: any) =>
      format.class === 'ad' && format.mimeType === 'application/x-mpegURL'
        ? { ...format, url: 'https://media.example/test/master-ad.m3u8' }
        : format,
    );
    const requests: string[] = [];
    const fetchImpl = asFetch(async (input) => {
      const url = urlOf(input);
      requests.push(url);
      if (url.startsWith('https://zdf-prod-futura.zdf.de/mediathekV2/document/')) {
        return jsonResponse(fixture);
      }
      if (url === 'https://media.example/test/master-ad.m3u8') {
        return textResponse(zdfMainManifest);
      }
      throw new Error(`unexpected ${url}`);
    });

    const plan = await resolvePastedUrl(zdfPublicUrl, { fetchImpl });
    expect(requests).toHaveLength(2);
    expect(plan.kind).toBe('hls');
    expect(plan.mediaItem.title).toBe('Die Last der Lügen');
    expect(plan.adStatus).toBe(AD_STATUS.SEPARATE_AD_TRACK);
    expect(plan.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_CLASS);
    expect(plan.audioTracks.map((track) => track.label)).toEqual([
      'TV Ton',
      'Originalton englisch',
      'Audiodeskription',
    ]);
    expect(plan.manifestAudioRenditions).toHaveLength(3);
  });

  it('falls back to the MediathekViewWeb progressive URL on a ZDF 404', async () => {
    const item = parseMvwItem(mvwFixture.result.results[1]);
    const fetchImpl = asFetch(async () => jsonResponse({}, 404));
    const plan = await resolveMvwItem(item, { fetchImpl });
    expect(plan.kind).toBe('progressive');
    expect(plan.fallbackUsed).toBe(true);
    expect(plan.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(plan.adEvidence).toBe(AD_EVIDENCE.NONE);
    expect(plan.streamUrl).toBe(item.streamUrl);
    expect(plan.note).toMatch(/HTTP 404/);
    expect(plan.note).toMatch(/fallback stream/i);
  });

  it('reports a clear 404 when no fallback URL exists', async () => {
    const fetchImpl = asFetch(async () => jsonResponse({}, 404));
    await expect(resolvePastedUrl(zdfPublicUrl, { fetchImpl })).rejects.toMatchObject({
      code: 'UNAVAILABLE',
      status: 404,
      message: 'This ZDF item was not found (HTTP 404) and has no fallback stream.',
    });
  });

  it('reports a malformed Futura response as a format error', async () => {
    const fetchImpl = asFetch(async () => new Response('<html>oops</html>', { status: 200 }));
    await expect(resolveZdf(zdfPublicUrl, { deps: { fetchImpl } })).rejects.toMatchObject({
      code: 'FORMAT',
      message: 'The service answered with an unexpected format.',
    });
  });
});

describe('KiKA resolution adapter', () => {
  it('resolves a KiKA page through channel metadata, assets and manifest', async () => {
    const requests: string[] = [];
    const fetchImpl = asFetch(async (input) => {
      const url = urlOf(input);
      requests.push(url);
      if (url.includes('/_next-api/proxy/v1/videos/')) return jsonResponse(kikaAssetsFixture);
      if (url.includes('/ackley/v1/channels/')) return jsonResponse(kikaChannelFixture);
      if (url.includes('master.m3u8')) return textResponse(kikaAdManifest);
      throw new Error(`unexpected ${url}`);
    });
    const plan = await resolveKika(
      'https://www.kika.de/filme/videos/audiodeskription/peterchens-mondfahrt-als-hoerfilm-100',
      { deps: { fetchImpl } },
    );
    expect(requests.some((url) => url.includes('/_next-api/proxy/v1/videos/'))).toBe(true);
    expect(requests.some((url) => url.includes('/ackley/v1/channels/'))).toBe(true);
    expect(plan.kind).toBe('hls');
    expect(plan.mediaItem.title).toBe('Peterchens Mondfahrt (AD)');
    expect(plan.adStatus).toBe(AD_STATUS.SEPARATE_HOERFILM);
    expect(plan.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_ENTRY);
    expect(plan.audioTracks.map((track) => track.label)).toEqual([
      'Audiodeskription',
      'TV Ton',
    ]);
  });

  it('falls back on a KiKA 404 and reports 404 without a fallback', async () => {
    const item = parseMvwItem(mvwFixture.result.results[0]);
    const fetchImpl = asFetch(async () => jsonResponse({}, 404));
    const plan = await resolveMvwItem(item, { fetchImpl });
    expect(plan.kind).toBe('progressive');
    expect(plan.fallbackUsed).toBe(true);
    expect(plan.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(plan.adEvidence).toBe(AD_EVIDENCE.NONE);
    expect(plan.note).toMatch(/HTTP 404/);

    await expect(
      resolveKika('https://www.kika.de/sendungen/videos/old-item-102', { deps: { fetchImpl } }),
    ).rejects.toMatchObject({
      code: 'UNAVAILABLE',
      status: 404,
      message: 'This KiKA item was not found (HTTP 404) and has no fallback stream.',
    });
  });
});

describe('direct HLS and error handling', () => {
  it('plays a pasted master with a neutral AD label via the accessibility characteristic', async () => {
    const fetchImpl = asFetch(async () => textResponse(characteristicsManifest));
    const plan = await resolvePastedUrl('https://media.example/live/master.m3u8', { fetchImpl });
    expect(plan.kind).toBe('hls');
    expect(plan.mediaItem.title).toBe('Pasted HLS stream');
    expect(plan.adStatus).toBe(AD_STATUS.SEPARATE_AD_TRACK);
    expect(plan.adEvidence).toBe(AD_EVIDENCE.MANIFEST_CHARACTERISTIC);
    expect(plan.audioTracks).toHaveLength(2);
    expect(plan.audioTracks[1]?.isAudioDescription).toBe(true);
  });

  it('rejects unsupported links and non-HLS content', async () => {
    await expect(resolvePastedUrl('not a link')).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    await expect(resolvePastedUrl('https://example.com/page')).rejects.toMatchObject({
      code: 'UNSUPPORTED',
    });
    await expect(
      resolvePastedUrl('https://media.example/master.m3u8', {
        fetchImpl: asFetch(async () => textResponse('not a playlist')),
      }),
    ).rejects.toMatchObject({
      code: 'FORMAT',
      message: 'The link did not return an HLS playlist.',
    });
  });

  it('reports a blocked manifest with its HTTP status', async () => {
    const fetchImpl = asFetch(async () => new Response('', { status: 403 }));
    await expect(
      resolvePastedUrl('https://media.example/blocked.m3u8', { fetchImpl }),
    ).rejects.toMatchObject({
      code: 'MANIFEST',
      status: 403,
      message:
        'The stream manifest could not be loaded (HTTP 403). It may be blocked by CORS, network, or region.',
    });
  });

  it('reports network failures honestly', async () => {
    const fetchImpl = asFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(resolveZdf(zdfPublicUrl, { deps: { fetchImpl } })).rejects.toMatchObject({
      code: 'NETWORK',
      message:
        'Network or CORS error. The browser cannot tell which. Check your connection and try again.',
    });
  });

  it('times out requests that do not answer', async () => {
    const fetchImpl = asFetch(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        }),
    );
    const started = Date.now();
    await expect(
      resolveZdf(zdfPublicUrl, { deps: { fetchImpl, timeoutMs: 20 } }),
    ).rejects.toMatchObject({
      code: 'TIMEOUT',
      message: 'The request timed out. Check your connection and try again.',
    });
    expect(Date.now() - started).toBeGreaterThanOrEqual(10);
  });

  it('reports external aborts as cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = asFetch(async (_input, init) => {
      if (init?.signal?.aborted) {
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      }
      return jsonResponse(zdfFixture);
    });
    await expect(
      resolveZdf(zdfPublicUrl, { deps: { fetchImpl, signal: controller.signal } }),
    ).rejects.toMatchObject({ code: 'ABORT' });
  });

  it('resolves an MVW progressive item without calling the network or claiming AD', async () => {
    const item = parseMvwItem(mvwFixture.result.results[2]);
    let called = false;
    const plan = await resolveMvwItem(item, {
      fetchImpl: asFetch(async () => {
        called = true;
        return jsonResponse({});
      }),
    });
    expect(called).toBe(false);
    expect(plan.kind).toBe('progressive');
    expect(plan.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(plan.adEvidence).toBe(AD_EVIDENCE.NONE);
    expect(plan.streamUrl).toBe(item.streamUrl);
  });

  it('wraps adapter errors in AppError with a safe message', async () => {
    const fetchImpl = asFetch(async () => {
      throw new Error('https://secret.example/path?token=abc');
    });
    try {
      await resolveZdf(zdfPublicUrl, { deps: { fetchImpl } });
      expect.unreachable('expected rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as Error).message).not.toContain('http');
      expect((error as Error).message).not.toContain('token');
    }
  });
});
