import { expect, test } from '@playwright/test';
import {
  BASE_URL,
  kikaChannelFixture,
  mockKikaAssets,
  mockKikaChannel,
  mockMvw,
  mockZdfFutura,
  mvwFallbackFixture,
  trackRuntime,
  videoTime,
} from './helpers';

test.describe('honest error paths', () => {
  test('shows HTTP and format errors from search', async ({ page }) => {
    const runtime = trackRuntime(page);
    await mockMvw(page, { err: 'server error' }, { status: 500 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.locator('#search-button').click();
    await expect(page.locator('#error-banner')).toHaveText(
      'Search failed: The service answered with HTTP 500.',
    );
    await expect(page.locator('#search-results .result-card')).toHaveCount(0);
    expect(runtime.pageErrors).toEqual([]);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockMvw(page, '{not valid json');
    await page.locator('#search-button').click();
    await expect(page.locator('#error-banner')).toHaveText(
      'Search failed: The service answered with an unexpected format.',
    );
    expect(runtime.pageErrors).toEqual([]);
  });

  test('reports an empty source selection', async ({ page }) => {
    await mockMvw(page, mvwFallbackFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.locator('#source-zdf').uncheck();
    await page.locator('#source-kika').uncheck();
    await page.locator('#search-button').click();
    await expect(page.locator('#error-banner')).toHaveText('Select at least one source.');
    await expect(page.locator('#search-results .result-card')).toHaveCount(0);
  });

  test('times out a slow ZDF request', async ({ page }) => {
    await mockZdfFutura(
      page,
      {},
      { delayMs: 700 },
    );
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.__HM_TEST__?.setFetchTimeoutMs(120));
    await page
      .getByLabel('ZDF, KiKA or .m3u8 link')
      .fill('https://www.zdf.de/video/serien/inspector-barnaby-104/die-last-der-luegen-100');
    await page.getByRole('button', { name: 'Play link' }).click();
    await expect(page.locator('#error-banner')).toHaveText(
      'Could not play this link: The request timed out. Check your connection and try again.',
    );
    await page.waitForTimeout(750);
  });

  test('reports network failures and blocked manifests', async ({ page }) => {
    const runtime = trackRuntime(page);
    await page.route(
      (url) => url.pathname === '/__hls/network-fail.m3u8',
      (route) => route.abort('failed'),
    );
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page
      .getByLabel('ZDF, KiKA or .m3u8 link')
      .fill('http://127.0.0.1:4173/__hls/network-fail.m3u8');
    await page.getByRole('button', { name: 'Play link' }).click();
    await expect(page.locator('#error-banner')).toHaveText(
      'Could not play this link: The stream manifest could not be loaded. The browser reported a network or CORS error.',
    );
    await expect(page.locator('#view-search')).toBeVisible();

    await page.route(
      (url) => url.pathname === '/__hls/blocked.m3u8',
      (route) =>
        route.fulfill({
          status: 403,
          headers: { 'content-type': 'text/plain' },
          body: 'Forbidden',
        }),
    );
    await page
      .getByLabel('ZDF, KiKA or .m3u8 link')
      .fill('http://127.0.0.1:4173/__hls/blocked.m3u8');
    await page.getByRole('button', { name: 'Play link' }).click();
    await expect(page.locator('#error-banner')).toHaveText(
      'Could not play this link: The stream manifest could not be loaded (HTTP 403). It may be blocked by CORS, network, or region.',
    );
    await expect(page.locator('#view-search')).toBeVisible();
    expect(runtime.pageErrors).toEqual([]);
  });

  test('rejects unsupported and non-playlist links', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('ZDF, KiKA or .m3u8 link').fill('not a link');
    await page.getByRole('button', { name: 'Play link' }).click();
    await expect(page.locator('#error-banner')).toHaveText(
      'Could not play this link: Enter a full link that starts with https://.',
    );

    await page.getByLabel('ZDF, KiKA or .m3u8 link').fill('https://example.com/page');
    await page.getByRole('button', { name: 'Play link' }).click();
    await expect(page.locator('#error-banner')).toHaveText(
      'Could not play this link: Unsupported link. Paste a zdf.de page, a kika.de page, or a public .m3u8 link.',
    );

    await page.route(
      (url) => url.pathname === '/__hls/not-a-playlist.m3u8',
      (route) =>
        route.fulfill({
          status: 200,
          headers: { 'content-type': 'text/plain' },
          body: 'this is not an HLS playlist',
        }),
    );
    await page
      .getByLabel('ZDF, KiKA or .m3u8 link')
      .fill('http://127.0.0.1:4173/__hls/not-a-playlist.m3u8');
    await page.getByRole('button', { name: 'Play link' }).click();
    await expect(page.locator('#error-banner')).toHaveText(
      'Could not play this link: The link did not return an HLS playlist.',
    );
  });

  test('falls back to the MediathekViewWeb stream for old ZDF and KiKA items', async ({ page }) => {
    const runtime = trackRuntime(page);
    await mockMvw(page, mvwFallbackFixture());
    await mockZdfFutura(page, {}, { status: 404 });
    await mockKikaChannel(page, {}, { status: 404 });
    await mockKikaAssets(page, {}, { status: 404 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await page.locator('#search-button').click();
    await page.getByRole('button', { name: 'Play Hörfassung: Die goldene Gans' }).click();
    await expect(page.locator('#player-title')).toHaveText('Hörfassung: Die goldene Gans');
    await expect(page.locator('#player-note')).toContainText('HTTP 404');
    await expect(page.locator('#player-note')).toContainText(
      'Using the MediathekViewWeb fallback stream',
    );
    await expect(page.locator('#selection-title')).toHaveText(
      'AD not verified — this stream has no track list',
    );
    let state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.planKind).toBe('progressive');
    expect(state?.adEvidence).toBe('none');
    expect(state?.adStatus).toBe('unverified');
    await expect(page.locator('#tracks-card')).toBeHidden();

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);

    await page.locator('#nav-search').click();
    await page.getByRole('button', { name: 'Play Patient (Hörfassung)' }).click();
    await expect(page.locator('#player-title')).toHaveText('Patient (Hörfassung)');
    await expect(page.locator('#player-note')).toContainText('HTTP 404');
    await expect(page.locator('#player-note')).toContainText(
      'Using the MediathekViewWeb fallback stream',
    );
    await expect(page.locator('#selection-title')).toHaveText(
      'AD not verified — this stream has no track list',
    );
    state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.planKind).toBe('progressive');
    expect(state?.adEvidence).toBe('none');
    expect(state?.adStatus).toBe('unverified');
    expect(runtime.pageErrors).toEqual([]);
  });

  test('shows the KiKA fallback note when channel and assets are missing', async ({ page }) => {
    await mockMvw(page, mvwFallbackFixture());
    await mockKikaChannel(page, kikaChannelFixture());
    await mockKikaAssets(page, {}, { status: 404 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.locator('#search-button').click();
    await page.getByRole('button', { name: 'Play Patient (Hörfassung)' }).click();
    await expect(page.locator('#player-title')).toHaveText('Patient (Hörfassung)');
    await expect(page.locator('#player-note')).toContainText('HTTP 404');
    await expect(page.locator('#player-note')).toContainText(
      'Using the MediathekViewWeb fallback stream',
    );
  });
});
