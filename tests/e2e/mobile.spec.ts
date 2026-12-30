import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  BASE_URL,
  mockMvw,
  mockZdfFutura,
  mvwCurrentFixture,
  search,
  zdfFixture,
} from './helpers';

fs.mkdirSync('artifacts', { recursive: true });

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 412, height: 915 },
];

async function expectAccessible(page: import('@playwright/test').Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(blocking, `${label}: ${JSON.stringify(blocking, null, 2)}`).toEqual([]);
}

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page, label: string) {
  const sizes = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    window: window.innerWidth,
  }));
  expect(sizes.document, `${label}: document scrollWidth`).toBeLessThanOrEqual(sizes.window);
  expect(sizes.body, `${label}: body scrollWidth`).toBeLessThanOrEqual(sizes.window);
}

async function expectTouchTargets(page: import('@playwright/test').Page, label: string) {
  const failures = await page.evaluate(() => {
    const bad: string[] = [];
    const isVisible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none'
      );
    };
    for (const element of Array.from(
      document.querySelectorAll('button, input, select, summary'),
    )) {
      if (!isVisible(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 48 || rect.height < 48) {
        const name = element.id ? `#${element.id}` : element.tagName.toLowerCase();
        bad.push(`${name} ${Math.round(rect.width)}x${Math.round(rect.height)}`);
      }
    }
    return bad;
  });
  expect(failures, `${label}: touch targets below 48 px`).toEqual([]);
}

async function expectBodyTextAtLeast18(page: import('@playwright/test').Page, label: string) {
  const failures = await page.evaluate(() => {
    const bad: string[] = [];
    const elements = document.querySelectorAll(
      'p, span, button, input, label, summary, h1, h2, li, a',
    );
    for (const element of Array.from(elements)) {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (
        rect.width === 0 ||
        rect.height === 0 ||
        style.display === 'none' ||
        style.visibility === 'hidden'
      ) {
        continue;
      }
      const hasText = Array.from(element.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      if (!hasText && element.tagName !== 'INPUT') continue;
      const size = parseFloat(style.fontSize);
      if (size < 18) {
        const name = element.id ? `#${element.id}` : element.tagName.toLowerCase();
        bad.push(`${name} ${size}px`);
      }
    }
    return bad;
  });
  expect(failures, `${label}: body text below 18 px`).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  const suffix = `${viewport.width}x${viewport.height}`;

  test(`minimal dark layout, touch, focus and accessibility at ${suffix}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await mockMvw(page, mvwCurrentFixture());
    await mockZdfFutura(page, zdfFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#search-input')).toBeVisible();
    await expect(page.locator('#search-button')).toHaveText('Suchen');
    await expect(page.locator('#source-zdf, #source-kika, #url-input, #url-form, #nav-search, #nav-player')).toHaveCount(0);
    await expect(page.locator('img, picture, svg')).toHaveCount(0);
    await expect(page.locator('#view-player')).toBeHidden();

    const backgroundColor = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(backgroundColor).toBe('rgb(11, 18, 17)');
    const bodyFontSize = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
    expect(bodyFontSize).toBeGreaterThanOrEqual(18);

    await expectNoHorizontalOverflow(page, `search ${suffix}`);
    await expectTouchTargets(page, `search ${suffix}`);
    await expectBodyTextAtLeast18(page, `search ${suffix}`);
    await expectAccessible(page, `search ${suffix}`);
    await page.screenshot({ path: `artifacts/mobile-${suffix}-search.png`, fullPage: true });

    await page.keyboard.press('Tab');
    const skipFocus = await page.evaluate(() => {
      const element = document.activeElement;
      const style = getComputedStyle(element ?? document.body);
      return {
        className: element?.className ?? '',
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    });
    expect(skipFocus.className).toContain('skip-link');
    expect(skipFocus.outlineStyle).not.toBe('none');
    expect(parseFloat(skipFocus.outlineWidth)).toBeGreaterThanOrEqual(2);

    await search(page);
    await expect(page.locator('#search-results .result-row')).toHaveCount(3);
    await expect(page.locator('#search-results .result-row').first()).toBeVisible();
    await expectNoHorizontalOverflow(page, `results ${suffix}`);
    await expectTouchTargets(page, `results ${suffix}`);
    await expectBodyTextAtLeast18(page, `results ${suffix}`);
    await expectAccessible(page, `results ${suffix}`);
    await page.screenshot({ path: `artifacts/mobile-${suffix}-results.png`, fullPage: true });

    await page.getByRole('button', { name: /Die Last der Lügen/ }).click();
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
    await expect(page.locator('#back-to-search')).toHaveText('‹ Suche');
    await expect(page.locator('#audio-type')).toBeVisible();
    await expect(page.locator('#view-player')).toBeVisible();
    await expect(
      page.locator('#show-video, #rate-label, #slower, #faster, #tracks-card, #track-list'),
    ).toHaveCount(0);
    await expect(page.locator('#sleep-timer')).not.toHaveAttribute('open', '');

    await expectNoHorizontalOverflow(page, `player ${suffix}`);
    await expectTouchTargets(page, `player ${suffix}`);
    await expectBodyTextAtLeast18(page, `player ${suffix}`);
    const playSize = await page.locator('#play-toggle').boundingBox();
    expect(playSize?.width ?? 0).toBeGreaterThanOrEqual(72);
    expect(playSize?.height ?? 0).toBeGreaterThanOrEqual(72);
    await expectAccessible(page, `player ${suffix}`);

    await page.locator('#back-to-search').focus();
    await page.keyboard.press('Tab');
    const playerFocus = await page.evaluate(() => {
      const element = document.activeElement;
      const style = getComputedStyle(element ?? document.body);
      return {
        id: element?.id ?? '',
        tag: element?.tagName ?? '',
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    });
    expect(playerFocus.id || playerFocus.tag).toBeTruthy();
    expect(playerFocus.outlineStyle).not.toBe('none');
    expect(parseFloat(playerFocus.outlineWidth)).toBeGreaterThanOrEqual(2);

    await page.screenshot({ path: `artifacts/mobile-${suffix}-player.png`, fullPage: true });

    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.waitForTimeout(50);
    const lightSchemeBackground = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(lightSchemeBackground).toBe(backgroundColor);
    const motion = await page.locator('#play-toggle').evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        transitionDuration: style.transitionDuration,
        animationDuration: style.animationDuration,
      };
    });
    expect(parseFloat(motion.transitionDuration)).toBeLessThanOrEqual(0.001);
    expect(parseFloat(motion.animationDuration)).toBeLessThanOrEqual(0.001);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
    await page.screenshot({
      path: `artifacts/mobile-${suffix}-player-dark.png`,
      fullPage: true,
    });
  });
}
