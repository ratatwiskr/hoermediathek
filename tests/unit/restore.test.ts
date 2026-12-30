import { describe, expect, it } from 'vitest';
import { AD_EVIDENCE, AD_STATUS } from '../../src/core/ad-status.js';
import { parseMvwItem } from '../../src/core/mediathekview.js';
import { resolveRestoredItem } from '../../src/app/adapters.js';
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

const mvwFixture = readFixtureJson<any>('mediathekview/query-ad-and-standard-2026-12-29.json');
const kikaAssetsFixture = readFixtureJson<any>('kika/assets-peterchens-mondfahrt-2026-12-29.json');
const kikaAdManifest = readFixtureText('kika/hls/master-ad-hoerfassung-2026-12-29.m3u8');

describe('restoring the last title', () => {
  it('keeps the stored KiKA title when channel metadata does not contain the teaser', async () => {
    const item = parseMvwItem(mvwFixture.result.results[0]);
    const requests: string[] = [];
    const fetchImpl = asFetch(async (input) => {
      const url = urlOf(input);
      requests.push(url);
      if (url.startsWith('https://mediathekviewweb.de/api/query')) return jsonResponse(mvwFixture);
      if (url.includes('/ackley/v1/channels/')) return jsonResponse({});
      if (url.includes('/_next-api/proxy/v1/videos/')) return jsonResponse(kikaAssetsFixture);
      if (url.includes('master.m3u8')) return textResponse(kikaAdManifest);
      throw new Error(`unexpected ${url}`);
    });

    const plan = await resolveRestoredItem(
      {
        id: item.id,
        source: item.source,
        title: item.title,
        publicUrl: item.publicUrl,
      },
      { fetchImpl },
    );

    expect(requests.some((url) => url.includes('/ackley/v1/channels/'))).toBe(true);
    expect(plan.mediaItem.title).toBe('Patient (Hörfassung)');
    expect(plan.mediaItem.title).not.toBe('KiKA video');
    expect(plan.kind).toBe('hls');
    expect(plan.adEvidence).toBe(AD_EVIDENCE.MANIFEST_LABEL);
  });

  it('restores an item through the MediathekViewWeb fallback stream when the broadcaster is gone', async () => {
    const item = parseMvwItem(mvwFixture.result.results[1]);
    const requests: string[] = [];
    const fetchImpl = asFetch(async (input) => {
      const url = urlOf(input);
      requests.push(url);
      if (url.startsWith('https://mediathekviewweb.de/api/query')) return jsonResponse(mvwFixture);
      if (url.startsWith('https://zdf-prod-futura.zdf.de/mediathekV2/document/')) {
        return jsonResponse({}, 404);
      }
      throw new Error(`unexpected ${url}`);
    });

    const plan = await resolveRestoredItem(
      {
        id: item.id,
        source: item.source,
        title: item.title,
        publicUrl: item.publicUrl,
      },
      { fetchImpl },
    );

    expect(requests.some((url) => url.startsWith('https://mediathekviewweb.de/api/query'))).toBe(
      true,
    );
    expect(plan.kind).toBe('progressive');
    expect(plan.fallbackUsed).toBe(true);
    expect(plan.mediaItem.title).toBe('Hörfassung: Die goldene Gans');
    expect(plan.streamUrl).toBe(item.streamUrl);
    expect(plan.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(plan.adEvidence).toBe(AD_EVIDENCE.NONE);
    expect(plan.note).toMatch(/HTTP 404/);
  });
});
