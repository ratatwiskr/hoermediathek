import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';

export const BASE_URL = 'http://127.0.0.1:4173';
export const LOCAL_HLS = `${BASE_URL}/__hls`;
export const STORAGE_KEY = 'hoermediathek.player.v1';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept',
  'access-control-max-age': '600',
};

export function fixtureText(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), 'fixtures', relativePath), 'utf8');
}

export function fixtureJson<T = any>(relativePath: string): T {
  return JSON.parse(fixtureText(relativePath)) as T;
}

function isMvwRequest(url: URL): boolean {
  return url.hostname === 'mediathekviewweb.de' && url.pathname === '/api/query';
}

function isZdfFuturaRequest(url: URL): boolean {
  return url.hostname === 'zdf-prod-futura.zdf.de' && url.pathname.startsWith('/mediathekV2/document/');
}

function isKikaChannelRequest(url: URL): boolean {
  return url.hostname === 'www.kika.de' && url.pathname.startsWith('/ackley/v1/channels/');
}

function isKikaAssetsRequest(url: URL): boolean {
  return url.hostname === 'www.kika.de' && url.pathname.includes('/_next-api/proxy/v1/videos/');
}

export function zdfFixture(
  baseHls = LOCAL_HLS,
  master = 'master-ad.m3u8',
  { adClass = true }: { adClass?: boolean } = {},
): any {
  const fixture = fixtureJson<any>('zdf/futura-die-last-der-luegen-2026-12-29.json');
  fixture.document.formitaeten = fixture.document.formitaeten
    .filter((format: any) => adClass || format.class !== 'ad')
    .map((format: any) =>
      format.mimeType === 'application/x-mpegURL'
        ? { ...format, url: `${baseHls}/${master}` }
        : format,
    );
  return fixture;
}

export function kikaAssetsFixture(baseHls = LOCAL_HLS, master = 'master-ad.m3u8'): any {
  const fixture = fixtureJson<any>('kika/assets-peterchens-mondfahrt-2026-12-29.json');
  fixture.assets = fixture.assets.map((asset: any) =>
    typeof asset.url === 'string' && asset.url.includes('.m3u8')
      ? { ...asset, url: `${baseHls}/${master}` }
      : asset,
  );
  return fixture;
}

export function kikaChannelFixture(): any {
  return fixtureJson<any>('kika/ackley-videos-mit-hoerfassung-2026-12-29.json');
}

export function mvwCurrentFixture(baseHls = LOCAL_HLS): any {
  const fixture = fixtureJson<any>('mediathekview/query-ad-and-standard-2026-12-29.json');
  const [kikaItem, zdfItem] = fixture.result.results;

  kikaItem.topic = 'Filme';
  kikaItem.title = 'Peterchens Mondfahrt (AD)';
  kikaItem.url_website =
    'https://www.kika.de/filme/videos/audiodeskription/peterchens-mondfahrt-als-hoerfilm-100';
  kikaItem.url_video = `${baseHls}/fallback.mp4`;
  kikaItem.url_video_low = `${baseHls}/fallback.mp4`;
  kikaItem.url_video_hd = `${baseHls}/fallback.mp4`;

  zdfItem.topic = 'Inspector Barnaby';
  zdfItem.title = 'Die Last der Lügen (Hörfassung)';
  zdfItem.url_website =
    'https://www.zdf.de/video/serien/inspector-barnaby-104/die-last-der-luegen-100';
  zdfItem.url_video = `${baseHls}/fallback.mp4`;
  zdfItem.url_video_low = `${baseHls}/fallback.mp4`;
  zdfItem.url_video_hd = `${baseHls}/fallback.mp4`;

  return fixture;
}

export function mvwFallbackFixture(baseHls = LOCAL_HLS): any {
  const fixture = fixtureJson<any>('mediathekview/query-ad-and-standard-2026-12-29.json');
  for (const item of fixture.result.results) {
    item.url_video = `${baseHls}/fallback.mp4`;
    item.url_video_low = `${baseHls}/fallback.mp4`;
    item.url_video_hd = `${baseHls}/fallback.mp4`;
  }
  return fixture;
}

async function fulfillWithDelay(fulfill: () => Promise<void>, delayMs: number): Promise<void> {
  if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  try {
    await fulfill();
  } catch {
    // The page may have aborted the request while the mocked answer was delayed.
  }
}

export async function mockMvw(
  page: Page,
  body: unknown,
  { status = 200, delayMs = 0 }: { status?: number; delayMs?: number } = {},
): Promise<void> {
  await page.route(isMvwRequest, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await fulfillWithDelay(
      async () => {
        await route.fulfill({
          status,
          headers: { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8' },
          body: typeof body === 'string' ? body : JSON.stringify(body),
        });
      },
      delayMs,
    );
  });
}

export async function mockZdfFutura(
  page: Page,
  body: unknown,
  { status = 200, delayMs = 0 }: { status?: number; delayMs?: number } = {},
): Promise<void> {
  await page.route(isZdfFuturaRequest, async (route) => {
    await fulfillWithDelay(
      async () => {
        await route.fulfill({
          status,
          headers: { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify(body),
        });
      },
      delayMs,
    );
  });
}

export async function mockKikaChannel(page: Page, body: unknown, { status = 200 } = {}): Promise<void> {
  await page.route(isKikaChannelRequest, async (route) => {
    await route.fulfill({
      status,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    });
  });
}

export async function mockKikaAssets(page: Page, body: unknown, { status = 200 } = {}): Promise<void> {
  await page.route(isKikaAssetsRequest, async (route) => {
    await route.fulfill({
      status,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    });
  });
}

export function collectHlsRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/__hls/')) requests.push(url.pathname);
  });
  return requests;
}

export function trackRuntime(page: Page): { pageErrors: string[]; consoleMessages: string[] } {
  const pageErrors: string[] = [];
  const consoleMessages: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
  return { pageErrors, consoleMessages };
}

export async function installMediaSessionSpy(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const holder = window as unknown as { __mediaActions?: string[] };
    holder.__mediaActions = [];
    if ('mediaSession' in navigator) {
      const original = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
      navigator.mediaSession.setActionHandler = (action, handler) => {
        holder.__mediaActions?.push(action);
        return original(action, handler);
      };
    }
  });
}

export async function seedStorage(page: Page, state: unknown): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      window.localStorage.setItem(key, value);
    },
    { key: STORAGE_KEY, value: JSON.stringify(state) },
  );
}

export const DEFAULT_SEARCH_TERM = 'Hörfassung';

export async function search(page: Page, term = DEFAULT_SEARCH_TERM): Promise<void> {
  if (term) await page.locator('#search-input').fill(term);
  await page.locator('#search-button').click();
}

export async function mockMvwByOffset(
  page: Page,
  handler: (
    body: {
      offset?: number;
      size?: number;
      queries?: Array<{ fields: string[]; query: string }>;
    },
    requestIndex: number,
  ) => { body: unknown; status?: number; delayMs?: number },
): Promise<{ requests: Array<{ offset: number; size: number }> }> {
  const requests: Array<{ offset: number; size: number }> = [];
  await page.route(isMvwRequest, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    let parsed: {
      offset?: number;
      size?: number;
      queries?: Array<{ fields: string[]; query: string }>;
    } = {};
    try {
      parsed = JSON.parse(request.postData() ?? '{}');
    } catch {
      // Keep defaults for malformed request bodies.
    }
    const offset = Number(parsed.offset) || 0;
    const size = Number(parsed.size) || 30;
    requests.push({ offset, size });
    const answer = handler({ ...parsed, offset, size }, requests.length - 1);
    await fulfillWithDelay(
      async () => {
        await route.fulfill({
          status: answer.status ?? 200,
          headers: { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8' },
          body:
            typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body),
        });
      },
      answer.delayMs ?? 0,
    );
  });
  return { requests };
}

export async function openZdfMaster(
  page: Page,
  master: string,
  { adClass = true } = {},
): Promise<void> {
  await mockMvw(page, mvwCurrentFixture());
  await mockZdfFutura(page, zdfFixture(LOCAL_HLS, master, { adClass }));
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await search(page);
  await page.getByRole('button', { name: /Die Last der Lügen/ }).click();
}

export async function videoTime(page: Page): Promise<number> {
  return page.locator('#media').evaluate((element) => (element as HTMLVideoElement).currentTime);
}
