import { expect, test } from '@playwright/test';
import {
  BASE_URL,
  fixtureJson,
  mockMvwByOffset,
  mockZdfFutura,
  search,
  trackRuntime,
  videoTime,
  zdfFixture,
} from './helpers';

const PAGE1 = fixtureJson('mediathekview/query-duplicates-page-1-2026-12-30.json');
const PAGE2 = fixtureJson('mediathekview/query-duplicates-page-2-2026-12-30.json');
const CURRENT = fixtureJson('mediathekview/query-ad-and-standard-2026-12-29.json');

async function withoutScrollLoader(page: import('@playwright/test').Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'IntersectionObserver', {
      configurable: true,
      value: undefined,
    });
  });
}

test.describe('search paging and duplicate merging', () => {
  test('loads 30 rows, appends the next page with Mehr laden and keeps row order', async ({ page }) => {
    await withoutScrollLoader(page);
    const runtime = trackRuntime(page);
    const paging = await mockMvwByOffset(page, (body) =>
      body.offset === 0 ? { body: PAGE1 } : { body: PAGE2 },
    );
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page, 'Hörfassung');

    await expect(page.locator('#search-results .result-row')).toHaveCount(30);
    await expect(page.locator('#load-more')).toBeVisible();
    await expect(page.locator('#load-more')).toHaveText('Mehr laden');
    const firstRow = page.locator('#search-results li[data-result-index="0"] button.result-row');
    await expect(firstRow).toContainText('Hörfassung: Warmes Bier geht nicht');
    const titlesBefore = await page.evaluate(
      () => window.__HM_TEST__?.getSearchRows().slice(0, 3).map((row) => row.title) ?? [],
    );

    await page.locator('#load-more').click();
    await expect(page.locator('#search-results .result-row')).toHaveCount(31);
    await expect(firstRow).toContainText('Hörfassung: Warmes Bier geht nicht');
    const titlesAfter = await page.evaluate(
      () => window.__HM_TEST__?.getSearchRows().slice(0, 3).map((row) => row.title) ?? [],
    );
    expect(titlesAfter).toEqual(titlesBefore);
    await expect(page.locator('#search-results li[data-result-index="30"]')).toContainText(
      'Hörfassung: Fahrrad',
    );
    await expect(page.locator('#load-more')).toBeHidden();
    await expect(page.locator('#search-more-status')).toHaveText('Keine weiteren Ergebnisse.');

    const rows = await page.evaluate(() => window.__HM_TEST__?.getSearchRows() ?? []);
    expect(rows).toHaveLength(31);
    expect(rows[0]?.variantCount).toBe(2);
    expect(rows[0]?.variantTitles).toEqual([
      'Hörfassung: Warmes Bier geht nicht',
      'Warmes Bier geht nicht (Audiodeskription)',
    ]);
    expect(rows[1]?.variantCount).toBe(2);
    expect(rows[30]?.title).toBe('Hörfassung: Fahrrad');
    expect(paging.requests.map((entry) => entry.offset)).toEqual([0, 30]);
    expect(paging.requests.every((entry) => entry.size === 30)).toBe(true);
    expect(runtime.pageErrors).toEqual([]);
  });

  test('loads the next page on scroll', async ({ page }) => {
    await mockMvwByOffset(page, (body) =>
      body.offset === 0 ? { body: PAGE1 } : { body: PAGE2 },
    );
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page, 'Hörfassung');
    await expect(page.locator('#search-results .result-row')).toHaveCount(30);

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.locator('#search-results .result-row')).toHaveCount(31);
    await expect(page.locator('#search-more-status')).toHaveText('Keine weiteren Ergebnisse.');
  });

  test('keeps loaded rows on a failed page and retries with Mehr laden', async ({ page }) => {
    await withoutScrollLoader(page);
    let pageTwoCalls = 0;
    const paging = await mockMvwByOffset(page, (body) => {
      if (body.offset === 0) return { body: PAGE1 };
      pageTwoCalls += 1;
      if (pageTwoCalls === 1) return { body: { err: 'server error' }, status: 500 };
      return { body: PAGE2 };
    });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page, 'Hörfassung');
    await expect(page.locator('#search-results .result-row')).toHaveCount(30);

    await page.locator('#load-more').click();
    await expect(page.locator('#search-more-status')).toHaveText(
      'Das geht gerade nicht. Bitte nochmal versuchen.',
    );
    await expect(page.locator('#search-results .result-row')).toHaveCount(30);
    await expect(page.locator('#load-more')).toBeVisible();
    await expect(page.locator('#load-more')).toBeEnabled();

    await page.locator('#load-more').click();
    await expect(page.locator('#search-results .result-row')).toHaveCount(31);
    await expect(page.locator('#search-more-status')).toHaveText('Keine weiteren Ergebnisse.');
    expect(paging.requests.map((entry) => entry.offset)).toEqual([0, 30, 30]);
  });

  test('empty field does nothing and a new search cancels the old page and resets paging', async ({
    page,
  }) => {
    await withoutScrollLoader(page);
    const paging = await mockMvwByOffset(page, (body) => {
      const term = body.queries?.[0]?.query ?? '';
      if (term === 'Alt') {
        if (body.offset === 0) return { body: PAGE1 };
        return { body: PAGE2, delayMs: 300 };
      }
      if (term === 'Neu') return { body: CURRENT };
      return { body: CURRENT };
    });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await page.locator('#search-button').click();
    await page.waitForTimeout(150);
    expect(paging.requests).toHaveLength(0);
    await expect(page.locator('#search-results .result-row')).toHaveCount(0);
    await expect(page.locator('#search-message')).toBeHidden();

    await search(page, 'Alt');
    await expect(page.locator('#search-results .result-row')).toHaveCount(30);
    await page.locator('#load-more').click();
    await page.locator('#search-input').fill('Neu');
    await page.locator('#search-button').click();
    await expect(page.locator('#search-results .result-row')).toHaveCount(3);
    await page.waitForTimeout(450);
    await expect(page.locator('#search-results .result-row')).toHaveCount(3);
    await expect(page.locator('#search-more-status')).toHaveText('Keine weiteren Ergebnisse.');
    expect(paging.requests.some((entry) => entry.offset === 30)).toBe(true);
  });

  test('tapping a merged row resolves the AD-hinted variant first and plays AD', async ({ page }) => {
    await withoutScrollLoader(page);
    let futuraRequests = 0;
    await mockMvwByOffset(page, (body) =>
      body.offset === 0 ? { body: PAGE1 } : { body: PAGE2 },
    );
    await page.route(
      (url) => url.hostname === 'zdf-prod-futura.zdf.de',
      async (route) => {
        futuraRequests += 1;
        const fixture = zdfFixture();
        await route.fulfill({
          status: 200,
          headers: {
            'access-control-allow-origin': '*',
            'content-type': 'application/json; charset=utf-8',
          },
          body: JSON.stringify(fixture),
        });
      },
    );
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page, 'Hörfassung');
    await page.locator('#load-more').click();
    await expect(page.locator('#search-results .result-row')).toHaveCount(31);

    await page.locator('#search-results li[data-result-index="0"] button.result-row').click();
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
    await expect(page.locator('#audio-type')).toHaveText('Audiodeskription');
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('ad-selected');
    expect(state?.selection?.adEvidence).toBe('source-ad-class');
    expect(futuraRequests).toBe(1);
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
  });

  test('shows Normalton for standard audio without an AD title', async ({ page }) => {
    await mockMvwByOffset(page, (body) => ({ body: body.offset === 0 ? PAGE1 : PAGE2 }));
    await mockZdfFutura(page, zdfFixture(undefined, 'master-standard.m3u8', { adClass: false }));
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page, 'Hörfassung');
    await page.locator('#search-results li[data-result-index="2"] button.result-row').click();
    await expect(page.locator('#audio-type')).toHaveText('Normalton');
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('standard-fallback');
    expect(state?.selection?.adEvidence).toBe('none');
  });
});
