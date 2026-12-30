import { expect, test } from '@playwright/test';
import {
  BASE_URL,
  collectHlsRequests,
  fixtureJson,
  installMediaSessionSpy,
  kikaAssetsFixture,
  mockKikaAssets,
  mockKikaChannel,
  mockMvw,
  mockZdfFutura,
  mvwCurrentFixture,
  openZdfMaster,
  search,
  trackRuntime,
  videoTime,
  zdfFixture,
} from './helpers';

test.describe('playback and AD selection', () => {
  test('tapping a result starts playback and auto-selects the ZDF AD rendition', async ({ page }) => {
    const runtime = trackRuntime(page);
    const requests = collectHlsRequests(page);
    await mockMvw(page, mvwCurrentFixture());
    await mockZdfFutura(page, zdfFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await search(page);
    await expect(page.locator('#search-results .result-row')).toHaveCount(3);
    await expect(page.locator('#search-results .chip, #search-results .description')).toHaveCount(0);

    const zdfRow = page.locator('#search-results li[data-result-index="1"] button.result-row');
    await expect(zdfRow).toContainText('Die Last der Lügen (Hörfassung)');
    await expect(zdfRow).toContainText('Inspector Barnaby');
    await expect(zdfRow).toContainText('1:27:21');
    expect(await zdfRow.evaluate((element) => element.tagName)).toBe('BUTTON');

    await zdfRow.click();
    await expect(page.locator('#view-player')).toBeVisible();
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
    await expect(page.locator('#audio-type')).toHaveText(
      'AD-Track: Audiodeskription (Quelle: ZDF-Stream-Klasse „ad“)',
    );

    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('ad-selected');
    expect(state?.selection?.adEvidence).toBe('source-ad-class');
    expect(state?.activeTrackIndex).toBe(1);

    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
    await expect(page.locator('#play-toggle')).toHaveAttribute('aria-label', 'Pause');
    await expect
      .poll(() => requests.includes('/__hls/audio/ad.m3u8') && requests.includes('/__hls/audio/ad-000.ts'))
      .toBe(true);
    expect(requests).not.toContain('/__hls/audio/standard.m3u8');

    expect(runtime.pageErrors).toEqual([]);
    expect(runtime.consoleMessages.filter((line) => /token=|https?:\/\//i.test(line))).toEqual([]);
    await page.screenshot({ path: 'artifacts/player-zdf-360x800.png', fullPage: true });
  });

  test('shows a large play button when the browser blocks autoplay', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLMediaElement.prototype.play;
      let blockedOnce = false;
      HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
        if (!blockedOnce) {
          blockedOnce = true;
          return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
        }
        return original.call(this);
      };
    });

    await mockMvw(page, mvwCurrentFixture());
    await mockZdfFutura(page, zdfFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page);
    await page.getByRole('button', { name: /Die Last der Lügen/ }).click();

    await expect(page.locator('#player-message')).toHaveText(
      'Der Browser hat das Abspielen noch nicht erlaubt. Tippe auf den großen Abspielen-Knopf.',
    );
    const playButton = page.locator('#play-toggle');
    await expect(playButton).toBeVisible();
    await expect(playButton).toHaveAttribute('aria-label', 'Abspielen');
    const box = await playButton.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(72);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(72);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('play-toggle');

    await playButton.click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
  });

  test('resolves a searched KiKA AD entry with source entry evidence', async ({ page }) => {
    const requests = collectHlsRequests(page);
    await mockMvw(page, mvwCurrentFixture());
    await mockKikaChannel(page, fixtureJson('kika/ackley-videos-mit-hoerfassung-2026-12-29.json'));
    await mockKikaAssets(page, kikaAssetsFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await search(page);
    await page.getByRole('button', { name: /Peterchens Mondfahrt \(AD\)/ }).click();
    await expect(page.locator('#player-title')).toHaveText('Peterchens Mondfahrt (AD)');
    await expect(page.locator('#audio-type')).toHaveText(
      'AD-Track: Audiodeskription (Quelle: AD-Eintrag des Senders)',
    );
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.planKind).toBe('hls');
    expect(state?.selection?.adEvidence).toBe('source-ad-entry');
    expect(state?.adStatus).toBe('separate-hoerfilm');

    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
    expect(requests).toContain('/__hls/audio/ad.m3u8');
  });

  test('standard-only master never shows an AD label or fetches an AD playlist', async ({ page }) => {
    const runtime = trackRuntime(page);
    const requests = collectHlsRequests(page);
    await openZdfMaster(page, 'master-standard.m3u8', { adClass: false });

    await expect(page.locator('#audio-type')).toHaveText(
      'Normalton – kein AD-Track in diesem Stream',
    );
    await expect(page.locator('#audio-type')).toHaveAttribute('data-status', 'standard-fallback');

    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('standard-fallback');
    expect(state?.selection?.adAvailable).toBe(false);
    expect(state?.selection?.adEvidence).toBe('none');
    expect(state?.adStatus).toBe('unverified');

    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
    await expect.poll(() => requests.includes('/__hls/audio/standard.m3u8')).toBe(true);
    expect(requests).not.toContain('/__hls/audio/ad.m3u8');
    expect(requests.some((url) => url.includes('/audio/ad'))).toBe(false);

    expect(runtime.pageErrors).toEqual([]);
    await page.screenshot({ path: 'artifacts/player-standard-360x800.png', fullPage: true });
  });

  test('selects an AD track by accessibility characteristic without a track list', async ({ page }) => {
    const requests = collectHlsRequests(page);
    await openZdfMaster(page, 'master-characteristics.m3u8', { adClass: false });

    await expect(page.locator('#audio-type')).toHaveText(
      'AD-Track: Deutsch (Quelle: HLS-Merkmal für Barrierefreiheit)',
    );
    await expect(page.locator('#track-list, #tracks-card')).toHaveCount(0);
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('ad-selected');
    expect(state?.selection?.adEvidence).toBe('manifest-characteristic');
    expect(state?.activeTrackIndex).toBe(1);

    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
    expect(requests).toContain('/__hls/audio/ad.m3u8');
  });

  test('controls, Media Session handlers and sleep timer work', async ({ page }) => {
    await installMediaSessionSpy(page);
    await openZdfMaster(page, 'master-ad.m3u8');
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
    await expect(page.locator('#audio-type')).toHaveText(
      'AD-Track: Audiodeskription (Quelle: ZDF-Stream-Klasse „ad“)',
    );
    await expect(page.locator('#show-video, #rate-label, #slower, #faster, #tracks-card')).toHaveCount(0);

    const actions = await page.evaluate(
      () => (window as unknown as { __mediaActions: string[] }).__mediaActions,
    );
    for (const action of [
      'play',
      'pause',
      'seekbackward',
      'seekforward',
      'seekto',
      'previoustrack',
      'nexttrack',
    ]) {
      expect(actions).toContain(action);
    }
    const metadataTitle = await page.evaluate(() => navigator.mediaSession.metadata?.title);
    expect(metadataTitle).toBe('Die Last der Lügen');

    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1.5);
    await expect(page.locator('#play-toggle')).toHaveAttribute('aria-label', 'Pause');

    await page.locator('#play-toggle').click();
    await expect(page.locator('#media')).toHaveJSProperty('paused', true);
    const pausedAt = await videoTime(page);
    await page.waitForTimeout(500);
    expect(Math.abs((await videoTime(page)) - pausedAt)).toBeLessThan(0.25);

    await page.locator('#skip-forward').click();
    await expect.poll(() => videoTime(page), { timeout: 5_000 }).toBeGreaterThan(29);
    await page.locator('#skip-back').click();
    await expect.poll(() => videoTime(page), { timeout: 5_000 }).toBeLessThan(5);

    await expect(page.locator('#seek')).toBeEnabled();
    await page.locator('#seek').fill('60');
    await expect.poll(() => videoTime(page), { timeout: 5_000 }).toBeGreaterThan(59);
    expect(Number(await page.locator('#seek').getAttribute('max'))).toBeGreaterThanOrEqual(99);

    const sleepTimer = page.locator('#sleep-timer');
    expect(await sleepTimer.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false);
    await expect(page.locator('#sleep-timer .chip-row')).toBeHidden();
    await page.locator('#sleep-timer summary').click();
    expect(await sleepTimer.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(true);
    await page.locator('[data-sleep="15"]').click();
    await expect(page.locator('#sleep-status')).toContainText('Schlaf-Timer: noch');
    await expect(page.locator('[data-sleep="15"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-sleep="off"]').click();
    await expect(page.locator('#sleep-status')).toHaveText('Kein Timer aktiv.');

    await page.locator('#play-toggle').click();
    await expect(page.locator('#media')).toHaveJSProperty('paused', false);
    await page.evaluate(() => window.__HM_TEST__?.startSleepSeconds(2));
    await expect(page.locator('#sleep-status')).toContainText('Schlaf-Timer');
    await page.waitForTimeout(650);
    const fading = await page.locator('#media').evaluate((video) => ({
      volume: (video as HTMLVideoElement).volume,
      paused: (video as HTMLVideoElement).paused,
    }));
    expect(fading.volume).toBeLessThan(1);
    expect(fading.paused).toBe(false);
    await expect(page.locator('#media')).toHaveJSProperty('paused', true, { timeout: 5_000 });
    await expect(page.locator('#player-progress-status')).toContainText('Schlaf-Timer');
    await expect(page.locator('#sleep-status')).toHaveText('Kein Timer aktiv.');
  });

  test('persists position and resumes after reload while the app opens on search', async ({ page }) => {
    await mockMvw(page, mvwCurrentFixture());
    await mockZdfFutura(page, zdfFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await search(page);
    await page.getByRole('button', { name: /Die Last der Lügen/ }).click();
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
    await expect(page.locator('#audio-type')).toHaveText(
      'AD-Track: Audiodeskription (Quelle: ZDF-Stream-Klasse „ad“)',
    );

    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(5.5);
    await page.locator('#play-toggle').click();
    await expect(page.locator('#media')).toHaveJSProperty('paused', true);
    const savedAt = await videoTime(page);
    expect(savedAt).toBeGreaterThan(5);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#view-search')).toBeVisible();
    await expect(page.locator('#view-player')).toBeHidden();
    await expect(page.locator('#search-message')).toBeHidden();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const state = window.__HM_TEST__?.getState();
            return state?.title ?? null;
          }),
        { timeout: 15_000 },
      )
      .toBe('Die Last der Lügen');
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.view).toBe('search');
    expect(state?.planKind).toBe('hls');
    expect(state?.selection?.status).toBe('ad-selected');
    await expect
      .poll(() => page.locator('#player-progress-status').textContent(), { timeout: 10_000 })
      .toMatch(/Fortgesetzt bei/);
    const resumedAt = await videoTime(page);
    expect(resumedAt).toBeGreaterThanOrEqual(5);
    expect(Math.abs(resumedAt - savedAt)).toBeLessThanOrEqual(2);
    await expect(page.locator('#media')).toHaveJSProperty('paused', true);
  });
});
