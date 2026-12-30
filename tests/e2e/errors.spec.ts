import { expect, test } from '@playwright/test';
import {
  BASE_URL,
  LOCAL_HLS,
  kikaAssetsFixture,
  kikaChannelFixture,
  mockKikaAssets,
  mockKikaChannel,
  mockMvw,
  mockZdfFutura,
  mvwCurrentFixture,
  mvwFallbackFixture,
  search,
  seedStorage,
  trackRuntime,
  videoTime,
  zdfFixture,
  fixtureJson,
} from './helpers';

function mvwWithoutFallback(): any {
  const fixture = mvwCurrentFixture();
  const zdfItem = fixture.result.results[1];
  zdfItem.url_video = '';
  zdfItem.url_video_low = '';
  zdfItem.url_video_hd = '';
  return fixture;
}

test.describe('plain-language errors, fallbacks and restore', () => {
  test('shows loading and errors near the search form', async ({ page }) => {
    const runtime = trackRuntime(page);
    await mockMvw(page, { err: 'server error' }, { status: 500 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page);
    await expect(page.locator('#search-message')).toHaveText(
      'Das geht gerade nicht. Bitte nochmal versuchen.',
    );
    await expect(page.locator('#search-message')).toHaveAttribute('role', 'alert');
    await expect(page.locator('#search-results .result-row')).toHaveCount(0);
    await expect(page.locator('#error-banner')).toHaveCount(0);
    expect(runtime.pageErrors).toEqual([]);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockMvw(page, '{not valid json');
    await search(page);
    await expect(page.locator('#search-message')).toHaveText(
      'Die Antwort war unerwartet. Bitte nochmal versuchen.',
    );
    expect(runtime.pageErrors).toEqual([]);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockMvw(page, mvwFallbackFixture(), { delayMs: 300 });
    await search(page);
    await expect(page.locator('#search-message')).toHaveText('Suche läuft …');
    await expect(page.locator('#search-results .result-row')).toHaveCount(3);
    await expect(page.locator('#search-message')).toBeHidden();
  });

  test('shows loading and errors in the tapped result row', async ({ page }) => {
    await mockMvw(page, mvwCurrentFixture());
    await mockZdfFutura(page, zdfFixture(), { delayMs: 400 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page);

    const rowMessage = page.locator('#search-results li[data-result-index="1"] .result-message');
    await page.locator('#search-results li[data-result-index="1"] button.result-row').click();
    await expect(rowMessage).toHaveText('Wird geladen …');
    await expect(rowMessage).toBeVisible();
    await expect(page.locator('#view-player')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
  });

  test('shows a plain error in the tapped row when the source fails', async ({ page }) => {
    await mockMvw(page, mvwWithoutFallback());
    await mockZdfFutura(page, {}, { status: 500 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page);

    await page.locator('#search-results li[data-result-index="1"] button.result-row').click();
    const rowMessage = page.locator('#search-results li[data-result-index="1"] .result-message');
    await expect(rowMessage).toHaveText('Das geht gerade nicht. Bitte nochmal versuchen.');
    await expect(rowMessage).toHaveAttribute('role', 'alert');
    await expect(page.locator('#view-search')).toBeVisible();
    await expect(page.locator('#search-results li[data-result-index="0"] .result-message')).toBeHidden();
  });

  test('times out a slow ZDF request at the tapped row', async ({ page }) => {
    await mockMvw(page, mvwWithoutFallback());
    await mockZdfFutura(page, {}, { delayMs: 700 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.__HM_TEST__?.setFetchTimeoutMs(120));
    await search(page);
    await page.locator('#search-results li[data-result-index="1"] button.result-row').click();
    await expect(
      page.locator('#search-results li[data-result-index="1"] .result-message'),
    ).toHaveText('Das dauert gerade zu lange. Bitte nochmal versuchen.');
    await expect(page.locator('#view-search')).toBeVisible();
    await page.waitForTimeout(750);
  });

  test('reports network failures at the tapped row', async ({ page }) => {
    const runtime = trackRuntime(page);
    await mockMvw(page, mvwWithoutFallback());
    await mockZdfFutura(page, zdfFixture(LOCAL_HLS, 'network-fail.m3u8', { adClass: false }));
    await page.route(
      (url) => url.pathname === '/__hls/network-fail.m3u8',
      (route) => route.abort('failed'),
    );
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page);
    await page.locator('#search-results li[data-result-index="1"] button.result-row').click();
    await expect(
      page.locator('#search-results li[data-result-index="1"] .result-message'),
    ).toHaveText('Das geht gerade nicht. Bitte prüfe deine Verbindung und versuch es nochmal.');
    await expect(page.locator('#view-search')).toBeVisible();
    expect(runtime.pageErrors).toEqual([]);
  });

  test('reports blocked manifests at the tapped row', async ({ page }) => {
    await mockMvw(page, mvwWithoutFallback());
    await mockZdfFutura(page, zdfFixture(LOCAL_HLS, 'blocked.m3u8', { adClass: false }));
    await page.route(
      (url) => url.pathname === '/__hls/blocked.m3u8',
      (route) =>
        route.fulfill({
          status: 403,
          headers: { 'content-type': 'text/plain' },
          body: 'Forbidden',
        }),
    );
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page);
    await page.locator('#search-results li[data-result-index="1"] button.result-row').click();
    await expect(
      page.locator('#search-results li[data-result-index="1"] .result-message'),
    ).toHaveText('Der Stream geht gerade nicht. Bitte nochmal versuchen.');
    await expect(page.locator('#view-search')).toBeVisible();
  });

  test('falls back to the MediathekViewWeb stream for old ZDF and KiKA items', async ({ page }) => {
    const runtime = trackRuntime(page);
    await mockMvw(page, mvwFallbackFixture());
    await mockZdfFutura(page, {}, { status: 404 });
    await mockKikaChannel(page, {}, { status: 404 });
    await mockKikaAssets(page, {}, { status: 404 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await search(page);
    await page.getByRole('button', { name: /Hörfassung: Die goldene Gans/ }).click();
    await expect(page.locator('#player-title')).toHaveText('Hörfassung: Die goldene Gans');
    await expect(page.locator('#audio-type')).toHaveText(
      'AD nicht bestätigt – dieser Stream hat keine Trackliste',
    );
    let state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.planKind).toBe('progressive');
    expect(state?.fallbackUsed).toBe(true);
    expect(state?.adEvidence).toBe('none');
    expect(state?.adStatus).toBe('unverified');
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);

    await page.locator('#back-to-search').click();
    await expect(page.locator('#view-search')).toBeVisible();
    await page.getByRole('button', { name: /Patient \(Hörfassung\)/ }).click();
    await expect(page.locator('#player-title')).toHaveText('Patient (Hörfassung)');
    state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.planKind).toBe('progressive');
    expect(state?.fallbackUsed).toBe(true);
    expect(state?.adEvidence).toBe('none');
    expect(runtime.pageErrors).toEqual([]);
  });

  test('keeps the fallback title when KiKA assets and channel are missing', async ({ page }) => {
    await mockMvw(page, mvwFallbackFixture());
    await mockKikaChannel(page, kikaChannelFixture());
    await mockKikaAssets(page, {}, { status: 404 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page);
    await page.getByRole('button', { name: /Patient \(Hörfassung\)/ }).click();
    await expect(page.locator('#player-title')).toHaveText('Patient (Hörfassung)');
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.planKind).toBe('progressive');
    expect(state?.fallbackUsed).toBe(true);
  });

  test('restoring the last KiKA title stays on search and keeps its name', async ({ page }) => {
    const fixture = fixtureJson<any>('mediathekview/query-ad-and-standard-2026-12-29.json');
    const last = fixture.result.results[0];
    await mockMvw(page, mvwFallbackFixture());
    await mockKikaChannel(page, kikaChannelFixture());
    await mockKikaAssets(page, kikaAssetsFixture());
    await seedStorage(page, {
      version: 1,
      positions: {},
      speed: 1,
      lastItem: {
        id: last.id,
        source: 'kika',
        title: 'Patient (Hörfassung)',
        publicUrl: last.url_website,
      },
    });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await expect(page.locator('#view-search')).toBeVisible();
    await expect(page.locator('#view-player')).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.__HM_TEST__?.getState().title ?? null), {
        timeout: 15_000,
      })
      .toBe('Patient (Hörfassung)');
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.view).toBe('search');
    expect(state?.planKind).toBe('hls');
    await expect(page.locator('#search-message')).toBeHidden();
    await expect(page.locator('#player-message')).toBeHidden();
  });

  test('restores the last title through the MediathekViewWeb fallback stream', async ({ page }) => {
    const fixture = fixtureJson<any>('mediathekview/query-ad-and-standard-2026-12-29.json');
    const last = fixture.result.results[1];
    await mockMvw(page, mvwFallbackFixture());
    await mockZdfFutura(page, {}, { status: 404 });
    await seedStorage(page, {
      version: 1,
      positions: {},
      speed: 1,
      lastItem: {
        id: last.id,
        source: 'zdf',
        title: last.title,
        publicUrl: last.url_website,
      },
    });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await expect(page.locator('#view-search')).toBeVisible();
    await expect(page.locator('#view-player')).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => window.__HM_TEST__?.getState().planKind ?? null), {
        timeout: 15_000,
      })
      .toBe('progressive');
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.view).toBe('search');
    expect(state?.title).toBe('Hörfassung: Die goldene Gans');
    expect(state?.fallbackUsed).toBe(true);
    await expect(page.locator('#search-message')).toBeHidden();
    await expect(page.locator('#player-message')).toBeHidden();
  });

  test('a failed restore stays silent and keeps the saved title', async ({ page }) => {
    const fixture = fixtureJson<any>('mediathekview/query-ad-and-standard-2026-12-29.json');
    const last = fixture.result.results[1];
    await mockMvw(page, { err: 'server error' }, { status: 500 });
    await mockZdfFutura(page, {}, { status: 404 });
    await seedStorage(page, {
      version: 1,
      positions: {},
      speed: 1,
      lastItem: {
        id: last.id,
        source: 'zdf',
        title: last.title,
        publicUrl: last.url_website,
      },
    });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);

    await expect(page.locator('#view-search')).toBeVisible();
    await expect(page.locator('#view-player')).toBeHidden();
    await expect(page.locator('#search-message')).toBeHidden();
    await expect(page.locator('#player-message')).toBeHidden();
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.view).toBe('search');
    expect(state?.title).toBeNull();
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem('hoermediathek.player.v1');
      return raw ? JSON.parse(raw) : null;
    });
    expect(stored?.lastItem?.title).toBe(last.title);
  });
});
