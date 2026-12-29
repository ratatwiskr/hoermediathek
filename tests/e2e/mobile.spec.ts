import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { BASE_URL, openPastedHls } from './helpers';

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
    for (const element of Array.from(document.querySelectorAll('button, input, select'))) {
      if (!isVisible(element)) continue;
      const input = element as HTMLInputElement;
      const target =
        element.tagName === 'INPUT' && input.type === 'checkbox'
          ? (element.closest('label') ?? element)
          : element;
      const rect = target.getBoundingClientRect();
      if (rect.width < 48 || rect.height < 48) {
        const name = element.id ? `#${element.id}` : element.tagName.toLowerCase();
        bad.push(`${name} ${Math.round(rect.width)}x${Math.round(rect.height)}`);
      }
    }
    return bad;
  });
  expect(failures, `${label}: touch targets below 48 px`).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  const suffix = `${viewport.width}x${viewport.height}`;

  test(`mobile layout, touch, focus and accessibility at ${suffix}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#search-heading')).toBeVisible();

    await expectNoHorizontalOverflow(page, `search ${suffix}`);
    await expectTouchTargets(page, `search ${suffix}`);
    await expectAccessible(page, `search ${suffix}`);

    await page.screenshot({ path: `artifacts/mobile-${suffix}-search.png`, fullPage: true });

    const lightBackground = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );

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

    await openPastedHls(page, 'master-ad.m3u8');
    await expect(page.locator('#selection-title')).toHaveText('AD track: Audiodeskription');
    await expect(page.locator('#track-list .track-item')).toHaveCount(3);

    await expectNoHorizontalOverflow(page, `player ${suffix}`);
    await expectTouchTargets(page, `player ${suffix}`);
    const playSize = await page.locator('#play-toggle').boundingBox();
    expect(playSize?.width ?? 0).toBeGreaterThanOrEqual(72);
    expect(playSize?.height ?? 0).toBeGreaterThanOrEqual(72);
    await expectAccessible(page, `player ${suffix}`);

    await page.locator('#player-title').focus();
    await page.keyboard.press('Tab');
    const playerFocus = await page.evaluate(() => {
      const element = document.activeElement;
      const style = getComputedStyle(element ?? document.body);
      return {
        id: element?.id ?? '',
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    });
    expect(playerFocus.id).toBe('show-video');
    expect(playerFocus.outlineStyle).not.toBe('none');
    expect(parseFloat(playerFocus.outlineWidth)).toBeGreaterThanOrEqual(2);

    await page.screenshot({ path: `artifacts/mobile-${suffix}-player.png`, fullPage: true });

    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expect
      .poll(async () => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .not.toBe(lightBackground);
    const darkBackground = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(darkBackground).not.toBe(lightBackground);
    const motion = await page.locator('#play-toggle').evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        transitionDuration: style.transitionDuration,
        animationDuration: style.animationDuration,
      };
    });
    expect(parseFloat(motion.transitionDuration)).toBeLessThanOrEqual(0.001);
    expect(parseFloat(motion.animationDuration)).toBeLessThanOrEqual(0.001);
    await page.screenshot({
      path: `artifacts/mobile-${suffix}-player-dark.png`,
      fullPage: true,
    });
  });
}
