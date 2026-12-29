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
  openPastedHls,
  trackRuntime,
  videoTime,
  zdfFixture,
} from './helpers';

test.describe('playback and AD selection', () => {
  test('resolves a searched ZDF item and auto-selects the AD rendition', async ({ page }) => {
    const runtime = trackRuntime(page);
    const requests = collectHlsRequests(page);
    await mockMvw(page, mvwCurrentFixture());
    await mockZdfFutura(page, zdfFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await page.locator('#search-button').click();
    await expect(page.locator('#search-summary')).toContainText('3 results');
    await expect(page.locator('#search-results .result-card')).toHaveCount(3);
    await expect(page.locator('#search-results .chip').first()).toHaveText('AD not checked');
    await expect(page.locator('#search-results .chip-hint')).toHaveCount(2);

    await page.getByRole('button', { name: 'Play Die Last der Lügen (Hörfassung)' }).click();
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');
    await expect(page.locator('#selection-title')).toHaveText('AD track: Audiodeskription');
    await expect(page.locator('#selection-detail')).toHaveText('(source: ZDF stream class "ad")');

    const adButton = page.locator('#track-list [data-action="select-track"]').nth(1);
    await expect(adButton).toContainText('Selected');
    await expect(adButton).toHaveAttribute('aria-pressed', 'true');
    await expect(adButton).toHaveAttribute('aria-label', 'Selected audio track Audiodeskription');
    await expect(page.locator('#track-list .track-item')).toHaveCount(3);
    await expect(page.locator('#track-list')).toContainText('TV Ton');
    await expect(page.locator('#track-list')).toContainText('Originalton englisch');

    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('ad-selected');
    expect(state?.selection?.adEvidence).toBe('source-ad-class');
    expect(state?.activeTrackIndex).toBe(1);

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
    await expect
      .poll(() => requests.includes('/__hls/audio/ad.m3u8') && requests.includes('/__hls/audio/ad-000.ts'))
      .toBe(true);
    expect(requests).not.toContain('/__hls/audio/standard.m3u8');

    expect(runtime.pageErrors).toEqual([]);
    expect(runtime.consoleMessages.filter((line) => /token=|https?:\/\//i.test(line))).toEqual([]);
    await page.screenshot({ path: 'artifacts/player-zdf-360x800.png', fullPage: true });
  });

  test('resolves a searched KiKA AD entry with source entry evidence', async ({ page }) => {
    const requests = collectHlsRequests(page);
    await mockMvw(page, mvwCurrentFixture());
    await mockKikaChannel(page, fixtureJson('kika/ackley-videos-mit-hoerfassung-2026-12-29.json'));
    await mockKikaAssets(page, kikaAssetsFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    await page.locator('#search-button').click();
    await page.getByRole('button', { name: 'Play Peterchens Mondfahrt (AD)' }).click();
    await expect(page.locator('#player-title')).toHaveText('Peterchens Mondfahrt (AD)');
    await expect(page.locator('#selection-title')).toHaveText('AD track: Audiodeskription');
    await expect(page.locator('#selection-detail')).toHaveText(
      '(source: broadcaster AD entry)',
    );
    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.planKind).toBe('hls');
    expect(state?.selection?.adEvidence).toBe('source-ad-entry');
    expect(state?.adStatus).toBe('separate-hoerfilm');

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
    expect(requests).toContain('/__hls/audio/ad.m3u8');
    await expect(page.locator('#selection-detail')).toContainText('broadcaster AD entry');
  });

  test('standard-only master never shows an AD label or fetches an AD playlist', async ({ page }) => {
    const runtime = trackRuntime(page);
    const requests = collectHlsRequests(page);
    await openPastedHls(page, 'master-standard.m3u8');

    await expect(page.locator('#selection-title')).toHaveText(
      'Standard audio — no AD track found in this stream',
    );
    await expect(page.locator('#track-list .track-item')).toHaveCount(1);
    await expect(page.locator('#track-list')).toContainText('TV Ton');
    await expect(page.locator('#track-list')).toContainText('Standard audio');
    await expect(page.locator('#track-list')).not.toContainText('AD track');

    const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('standard-fallback');
    expect(state?.selection?.adAvailable).toBe(false);
    expect(state?.selection?.adEvidence).toBe('none');
    expect(state?.adStatus).toBe('unverified');

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
    await expect.poll(() => requests.includes('/__hls/audio/standard.m3u8')).toBe(true);
    expect(requests).not.toContain('/__hls/audio/ad.m3u8');
    expect(requests.some((path) => path.includes('-ad-'))).toBe(false);

    expect(runtime.pageErrors).toEqual([]);
    await page.screenshot({ path: 'artifacts/player-standard-360x800.png', fullPage: true });
  });

  test('lists manual HLS tracks, selects AD by characteristic and switches to standard and back', async ({ page }) => {
    const requests = collectHlsRequests(page);
    await openPastedHls(page, 'master-characteristics.m3u8');

    await expect(page.locator('#selection-title')).toHaveText('AD track: Deutsch');
    await expect(page.locator('#selection-detail')).toHaveText(
      '(source: HLS manifest accessibility characteristic)',
    );
    const trackButtons = page.locator('#track-list [data-action="select-track"]');
    await expect(trackButtons).toHaveCount(2);
    await expect(trackButtons.nth(1)).toHaveAttribute('aria-label', 'Selected audio track Deutsch');
    await expect(trackButtons.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#track-list')).toContainText('Standard audio');
    await expect(page.locator('#track-list')).toContainText(
      'AD track (source: HLS manifest accessibility characteristic)',
    );

    let state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('ad-selected');
    expect(state?.selection?.adEvidence).toBe('manifest-characteristic');

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
    expect(requests).toContain('/__hls/audio/ad.m3u8');

    await trackButtons.nth(0).click();
    await expect(page.locator('#selection-title')).toHaveText('Standard audio selected');
    await expect(page.locator('#selection-detail')).toContainText('An AD track is available');
    state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('standard-fallback');
    expect(state?.selection?.adAvailable).toBe(true);
    expect(state?.selection?.adEvidence).toBe('none');
    expect(state?.activeTrackIndex).toBe(0);
    await expect(trackButtons.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(trackButtons.nth(1)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => requests.includes('/__hls/audio/standard.m3u8')).toBe(true);

    await trackButtons.nth(1).click();
    await expect(page.locator('#selection-title')).toHaveText('AD track: Deutsch');
    await expect(page.locator('#selection-detail')).toHaveText(
      '(source: HLS manifest accessibility characteristic)',
    );
    state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
    expect(state?.selection?.status).toBe('ad-selected');
    expect(state?.selection?.adEvidence).toBe('manifest-characteristic');
    expect(state?.activeTrackIndex).toBe(1);
  });

  test('controls, Media Session handlers, speed and sleep timer work', async ({ page }) => {
    await installMediaSessionSpy(page);
    await openPastedHls(page, 'master-ad.m3u8');
    await expect(page.locator('#selection-title')).toHaveText('AD track: Audiodeskription');
    await expect(page.locator('#selection-detail')).toHaveText(
      '(source: HLS manifest audio label)',
    );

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
    expect(metadataTitle).toBe('Pasted HLS stream');

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(1.5);
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.locator('#media')).toHaveJSProperty('paused', true);
    const pausedAt = await videoTime(page);
    await page.waitForTimeout(500);
    expect(Math.abs((await videoTime(page)) - pausedAt)).toBeLessThan(0.25);

    await page.getByRole('button', { name: 'Forward 30 seconds' }).click();
    await expect.poll(() => videoTime(page), { timeout: 5_000 }).toBeGreaterThan(29);
    await page.getByRole('button', { name: 'Back 30 seconds' }).click();
    await expect.poll(() => videoTime(page), { timeout: 5_000 }).toBeLessThan(5);

    await expect(page.locator('#seek')).toBeEnabled();
    await page.locator('#seek').fill('60');
    await expect.poll(() => videoTime(page), { timeout: 5_000 }).toBeGreaterThan(59);
    expect(Number(await page.locator('#seek').getAttribute('max'))).toBeGreaterThanOrEqual(99);

    await page.getByRole('button', { name: 'Faster' }).click();
    await expect.poll(() => page.locator('#media').evaluate((video) => (video as HTMLVideoElement).playbackRate)).toBe(1.1);
    await expect(page.locator('#rate-label')).toHaveText('1.1×');
    await page.getByRole('button', { name: 'Slower' }).click();
    await expect(page.locator('#rate-label')).toHaveText('1.0×');

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('#media')).toHaveJSProperty('paused', false);
    await page.evaluate(() => window.__HM_TEST__?.startSleepSeconds(2));
    await expect(page.locator('#sleep-status')).toContainText('Sleep timer');
    await page.waitForTimeout(650);
    const fading = await page.locator('#media').evaluate((video) => ({
      volume: (video as HTMLVideoElement).volume,
      paused: (video as HTMLVideoElement).paused,
    }));
    expect(fading.volume).toBeLessThan(1);
    expect(fading.paused).toBe(false);
    await expect(page.locator('#media')).toHaveJSProperty('paused', true, { timeout: 5_000 });
    await expect(page.locator('#player-progress-status')).toContainText(
      'Sleep timer ended playback.',
    );
    await expect(page.locator('#sleep-status')).toHaveText('No timer active.');
  });

  test('persists playback position and speed and resumes after reload', async ({ page }) => {
    await mockMvw(page, mvwCurrentFixture());
    await mockZdfFutura(page, zdfFixture());
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.locator('#search-button').click();
    await page.getByRole('button', { name: 'Play Die Last der Lügen (Hörfassung)' }).click();
    await expect(page.locator('#selection-title')).toHaveText('AD track: Audiodeskription');
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen');

    await page.getByRole('button', { name: 'Faster' }).click();
    await expect(page.locator('#rate-label')).toHaveText('1.1×');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(5.5);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const savedAt = await videoTime(page);
    expect(savedAt).toBeGreaterThan(5);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#player-title')).toHaveText('Die Last der Lügen', {
      timeout: 15_000,
    });
    await expect(page.locator('#selection-title')).toHaveText('AD track: Audiodeskription');
    await expect
      .poll(() => page.locator('#player-progress-status').textContent(), { timeout: 10_000 })
      .toMatch(/Resumed at/);
    const resumedAt = await videoTime(page);
    expect(resumedAt).toBeGreaterThanOrEqual(5);
    expect(Math.abs(resumedAt - savedAt)).toBeLessThanOrEqual(2);
    await expect(page.locator('#media')).toHaveJSProperty('paused', true);
    await expect(page.locator('#rate-label')).toHaveText('1.1×');
    expect(
      await page.locator('#media').evaluate((video) => (video as HTMLVideoElement).playbackRate),
    ).toBe(1.1);
  });
});
