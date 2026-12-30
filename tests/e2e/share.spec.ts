import { expect, test } from '@playwright/test';
import {
  BASE_URL,
  LOCAL_HLS,
  mockZdfFutura,
  openZdfMaster,
  seedStorage,
  videoTime,
  zdfFixture,
} from './helpers';

const ZDF_PUBLIC_URL =
  'https://www.zdf.de/video/serien/inspector-barnaby-104/die-last-der-luegen-100';

function shareLink(seconds: number, title = 'Die Last der Lügen'): string {
  return `${BASE_URL}/#play=${encodeURIComponent(ZDF_PUBLIC_URL)}&t=${seconds}&n=${encodeURIComponent(title)}`;
}

test.describe('share links', () => {
  test('Senden uses navigator.share and carries page URL, position and title', async ({ page }) => {
    await page.addInitScript(() => {
      const holder = window as unknown as { __shared?: Array<{ title?: string; url?: string }> };
      holder.__shared = [];
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: { title?: string; url?: string }) => {
          holder.__shared?.push({ title: data.title, url: data.url });
        },
      });
    });
    await openZdfMaster(page, 'master-ad.m3u8');
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
    const shareButton = page.locator('#share-button');
    await expect(shareButton).toBeVisible();
    await expect(shareButton).toHaveText('Senden');

    await page.locator('#seek').fill('40');
    await expect.poll(() => videoTime(page), { timeout: 5_000 }).toBeGreaterThan(39);
    await shareButton.click();
    await expect(page.locator('#share-status')).toHaveText('Link gesendet.');
    const shared = await page.evaluate(
      () => (window as unknown as { __shared?: Array<{ title?: string; url?: string }> }).__shared,
    );
    expect(shared).toHaveLength(1);
    const url = new URL(shared?.[0]?.url ?? '');
    expect(url.origin).toBe(BASE_URL);
    const params = new URLSearchParams(url.hash.replace(/^#/, ''));
    expect(params.get('play')).toBe(ZDF_PUBLIC_URL);
    expect(Number(params.get('t'))).toBeGreaterThanOrEqual(39);
    expect(params.get('n')).toBe('Die Last der Lügen');
  });

  test('Link kopieren falls back to the clipboard and Senden is hidden without a page URL', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const holder = window as unknown as { __copied?: string[] };
      holder.__copied = [];
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            holder.__copied?.push(text);
          },
        },
      });
    });
    await openZdfMaster(page, 'master-ad.m3u8');
    const shareButton = page.locator('#share-button');
    await expect(shareButton).toHaveText('Link kopieren');
    await shareButton.click();
    await expect(page.locator('#share-status')).toHaveText('Link kopiert.');
    const copied = await page.evaluate(
      () => (window as unknown as { __copied?: string[] }).__copied ?? [],
    );
    expect(copied).toHaveLength(1);
    expect(copied[0]).toContain('#play=');
    expect(copied[0]).toContain('&t=');
    expect(copied[0]).toContain('&n=');

    await page.evaluate(`window.__HM_TEST__?.openUrl(${JSON.stringify(`${LOCAL_HLS}/master-ad.m3u8`)})`);
    await expect(page.locator('#player-title')).toHaveText('Pasted HLS stream');
    await expect(page.locator('#share-button')).toBeHidden();
  });

  test('opens a share link in a second empty context and lands within 3 s of the position', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await mockZdfFutura(page, zdfFixture());
    await page.goto(shareLink(40), { waitUntil: 'domcontentloaded' });

    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
    const start = page.locator('#shared-start');
    await expect(start).toBeVisible();
    await expect(start).toHaveText('Ab 0:40 abspielen');

    await start.click();
    await expect(page.locator('#media')).toHaveJSProperty('paused', false);
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(39);
    const landedAt = await videoTime(page);
    expect(landedAt).toBeGreaterThanOrEqual(39);
    expect(landedAt).toBeLessThanOrEqual(43.5);
    await context.close();
  });

  test('the link position wins over the locally saved position', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await mockZdfFutura(page, zdfFixture());
    await seedStorage(page, {
      version: 1,
      positions: { 'die-last-der-luegen-100': 70 },
      speed: 1,
    });
    await page.goto(shareLink(10), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#shared-start')).toHaveText('Ab 0:10 abspielen');
    await page.locator('#shared-start').click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(9);
    const landedAt = await videoTime(page);
    expect(landedAt).toBeLessThan(15);
    await context.close();
  });

  test('broken and expired links show one sentence and Zur Suche', async ({ page }) => {
    await page.goto(`${BASE_URL}/#play=http%3A%2F%2Fwww.zdf.de%2Fvideo%2Ffoo-100&t=10&n=Test`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('#view-link-error')).toBeVisible();
    await expect(page.locator('#link-error-message')).toHaveText('Dieser Link geht nicht mehr.');
    await expect(page.locator('#link-error-search')).toHaveText('Zur Suche');
    await expect(page.locator('#view-search')).toBeHidden();
    await expect(page.locator('#view-player')).toBeHidden();
    await page.locator('#link-error-search').click();
    await expect(page.locator('#view-search')).toBeVisible();
    await expect(page.locator('#view-link-error')).toBeHidden();

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockZdfFutura(page, {}, { status: 404 });
    await page.goto(shareLink(10), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#view-link-error')).toBeVisible();
    await expect(page.locator('#link-error-message')).toHaveText('Dieser Link geht nicht mehr.');
    await expect(page.locator('#link-error-search')).toBeVisible();
    await expect(page.locator('#player-message')).toBeHidden();
    await page.locator('#link-error-search').click();
    await expect(page.locator('#view-search')).toBeVisible();
  });
});
