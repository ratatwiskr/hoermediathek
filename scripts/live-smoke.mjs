import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { firefox } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = 'http://127.0.0.1:4173';
const MVW_URL = 'https://mediathekviewweb.de/api/query';
const ZDF_BASE = 'https://zdf-prod-futura.zdf.de/mediathekV2/document/';
const KIKA_CHANNEL_URL =
  'https://www.kika.de/ackley/v1/channels/videos-mit-hoerfassung-102?platform=kikade';
const KIKA_ASSETS_BASE = 'https://www.kika.de/_next-api/proxy/v1/videos/';

function sanitizeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[redacted-url]')
    .replace(/\b(token|cookie|authorization|audiotrack)=[^\s&"']+/gi, '$1=[redacted]')
    .slice(0, 600);
}

async function getJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Accept: 'application/json', ...(options.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('response was not valid JSON');
  }
}

async function getText(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, */*' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

function zdfIdFromUrl(value) {
  try {
    const url = new URL(value);
    if (!/(^|\.)zdf\.de$/i.test(url.hostname)) return null;
    const last = url.pathname.split('/').filter(Boolean).at(-1) ?? '';
    return last.replace(/\.html?$/i, '') || null;
  } catch {
    return null;
  }
}

async function discoverZdf() {
  const candidates = ['die-last-der-luegen-100'];
  try {
    const data = await getJson(MVW_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        queries: [
          { fields: ['topic', 'title'], query: 'Hörfassung' },
          { fields: ['channel'], query: 'ZDF' },
        ],
        sortBy: 'filmlisteTimestamp',
        sortOrder: 'desc',
        future: false,
        offset: 0,
        size: 20,
      }),
    });
    for (const result of data?.result?.results ?? []) {
      const id = zdfIdFromUrl(result?.url_website);
      if (id && !candidates.includes(id)) candidates.push(id);
    }
  } catch {
    // The known current item is still tried below.
  }

  let lastError = 'no ZDF candidate';
  for (const id of candidates.slice(0, 8)) {
    try {
      const data = await getJson(`${ZDF_BASE}${encodeURIComponent(id)}`);
      const doc = data?.document;
      if (!doc || !Array.isArray(doc.formitaeten)) throw new Error('unexpected Futura response');
      const formats = doc.formitaeten.filter((format) => format && typeof format.url === 'string');
      const hlsFormats = formats.filter((format) =>
        /mpegurl|m3u8/i.test(`${format.mimeType ?? ''} ${format.type ?? ''} ${format.url}`),
      );
      const adHls = hlsFormats.find((format) => format.class === 'ad');
      const mainHls = hlsFormats.find((format) => format.class === 'main');
      const masterUrl = (adHls ?? mainHls ?? hlsFormats[0])?.url;
      if (!masterUrl) throw new Error('no HLS format in Futura response');
      const pageUrl =
        typeof doc.sharingUrl === 'string' && zdfIdFromUrl(doc.sharingUrl)
          ? doc.sharingUrl
          : `https://www.zdf.de/video/${encodeURIComponent(id)}`;
      const masterText = await getText(masterUrl);
      return {
        masterUrl,
        masterText,
        pageUrl,
        hasAdClass: formats.some((format) => format.class === 'ad'),
        hasAdRendition: Boolean(findAdPlaylistUrl(masterUrl, masterText)),
      };
    } catch (error) {
      lastError = sanitizeError(error);
    }
  }
  throw new Error(`ZDF Futura did not resolve a current HLS item (${lastError})`);
}

async function discoverKika() {
  const channel = await getJson(KIKA_CHANNEL_URL);
  const clusters = Array.isArray(channel?.plusContent) ? channel.plusContent : [];
  const teasers = clusters.flatMap((cluster) =>
    Array.isArray(cluster?.teasers) ? cluster.teasers : [],
  );
  const candidates = [
    ...teasers.filter(
      (teaser) =>
        teaser?.videoDetails?.hasAdVideo === true || teaser?.videoDetails?.videoType === 'adContent',
    ),
    ...teasers,
  ];

  let lastError = 'no KiKA teaser';
  let firstResolved = null;
  const seen = new Set();
  for (const teaser of candidates) {
    if (!teaser?.id || seen.has(teaser.id)) continue;
    seen.add(teaser.id);
    if (seen.size > 10) break;
    try {
      const assets = await getJson(
        `${KIKA_ASSETS_BASE}${encodeURIComponent(teaser.id)}/assets?platform=kikade`,
      );
      const hls = (assets?.assets ?? []).find(
        (asset) => typeof asset?.url === 'string' && /\.m3u8(\?|$)/i.test(asset.url),
      );
      if (!hls) throw new Error('no HLS asset');
      const urlPath = String(teaser.urlPath ?? '').replace(/\/+$/, '');
      const pageUrl = urlPath
        ? `https://www.kika.de${urlPath}/${encodeURIComponent(teaser.id)}`
        : `https://www.kika.de/${encodeURIComponent(teaser.id)}`;
      const masterText = await getText(hls.url);
      const result = {
        masterUrl: hls.url,
        masterText,
        pageUrl,
        adEntry: teaser?.videoDetails?.hasAdVideo === true || teaser?.videoDetails?.videoType === 'adContent',
        hasAdRendition: Boolean(findAdPlaylistUrl(hls.url, masterText)),
      };
      if (result.hasAdRendition) return result;
      if (!firstResolved) firstResolved = result;
    } catch (error) {
      lastError = sanitizeError(error);
    }
  }
  if (firstResolved) return firstResolved;
  throw new Error(`KiKA assets did not resolve a current HLS item (${lastError})`);
}

function parseAttributeList(text) {
  const attrs = {};
  const regex = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/g;
  let match;
  while ((match = regex.exec(text))) attrs[match[1]] = match[3] !== undefined ? match[3] : match[2];
  return attrs;
}

function findAdPlaylistUrl(masterUrl, manifestText) {
  for (const rawLine of manifestText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('#EXT-X-MEDIA:')) continue;
    const attrs = parseAttributeList(line.slice('#EXT-X-MEDIA:'.length));
    if (attrs.TYPE !== 'AUDIO' || !attrs.URI) continue;
    const isAd =
      /audiodeskription|hörfilm|hoerfilm|hörfassung|hoerfassung|audio[-\s]?description/i.test(
        `${attrs.NAME ?? ''} ${attrs['GROUP-ID'] ?? ''}`,
      ) || /public\.accessibility\.describes-video/i.test(attrs.CHARACTERISTICS ?? '');
    if (isAd) return new URL(attrs.URI, masterUrl).href;
  }
  return null;
}

async function main() {
  const report = {
    timestamp: new Date().toISOString(),
    ok: false,
    checks: {
      mediathekview: { searchResults: 0, allUnverified: false },
      zdf: { resolved: false, adClassPresent: false, adRenditionPresent: false },
      kika: { resolved: false, adEntryPresent: false, adRenditionPresent: false },
      playback: {
        source: null,
        adTrackSelected: false,
        adEvidence: null,
        selectionLabel: null,
        adPlaylistRequested: false,
        timeAdvanced: false,
        secondsPlayed: 0,
        playbackError: null,
      },
    },
    errors: [],
  };

  const errors = report.errors;
  let server = null;
  let browser = null;

  try {
    const [zdfResult, kikaResult] = await Promise.allSettled([
      discoverZdf(),
      discoverKika(),
    ]);

    let zdf = null;
    if (zdfResult.status === 'fulfilled') {
      zdf = zdfResult.value;
      report.checks.zdf = {
        resolved: true,
        adClassPresent: zdf.hasAdClass,
        adRenditionPresent: zdf.hasAdRendition,
      };
    } else {
      errors.push(sanitizeError(zdfResult.reason));
    }

    let kika = null;
    if (kikaResult.status === 'fulfilled') {
      kika = kikaResult.value;
      report.checks.kika = {
        resolved: true,
        adEntryPresent: kika.adEntry,
        adRenditionPresent: kika.hasAdRendition,
      };
    } else {
      errors.push(sanitizeError(kikaResult.reason));
    }

    server = await createServer({
      root,
      configFile: path.join(root, 'vite.config.ts'),
      server: { host: '127.0.0.1', port: 4173, strictPort: true },
      clearScreen: false,
    });
    await server.listen();

    browser = await firefox.launch({ headless: true, timeout: 30_000 });
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
    const requests = [];
    page.on('request', (request) => requests.push(request.url()));

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    try {
      await page.locator('#search-input').fill('Hörfassung');
      await page.locator('#search-button').click();
      await page.waitForFunction(
        () => {
          const message = document.querySelector('#search-message');
          const busy =
            message && !message.hidden && message.textContent?.trim() === 'Suche läuft …';
          const rows = document.querySelectorAll('#search-results .result-row').length;
          const hasMessage = message && !message.hidden;
          return !busy && (rows > 0 || hasMessage);
        },
        null,
        { timeout: 30_000 },
      );
      const searchError = await page.locator('#search-message').isVisible()
        ? (await page.locator('#search-message').textContent())?.trim()
        : '';
      if (searchError) throw new Error(searchError);
      const count = await page.locator('#search-results .result-row').count();
      const results = await page.evaluate(() => window.__HM_TEST__?.getSearchResults() ?? []);
      const allUnverified =
        count > 0 &&
        results.length === count &&
        results.every((item) => item.adStatus === 'unverified');
      report.checks.mediathekview = { searchResults: count, allUnverified };
      if (count === 0) errors.push('MediathekViewWeb live search returned no results.');
      else if (!allUnverified) errors.push('MediathekViewWeb live results were not all unverified.');
    } catch (error) {
      errors.push(`MediathekViewWeb live search failed: ${sanitizeError(error)}`);
    }

    const target = kika?.hasAdRendition
      ? { ...kika, source: 'kika' }
      : zdf?.hasAdRendition
        ? { ...zdf, source: 'zdf' }
        : kika
          ? { ...kika, source: 'kika' }
          : zdf
            ? { ...zdf, source: 'zdf' }
            : null;

    if (target) {
      report.checks.playback.source = target.source;
      try {
        const adPlaylistUrl = target.hasAdRendition
          ? findAdPlaylistUrl(target.masterUrl, target.masterText)
          : null;
        if (!adPlaylistUrl) errors.push('The live master playlist did not expose an AD audio rendition.');

        await page.evaluate(async (url) => {
          await window.__HM_TEST__?.openUrl(url);
        }, target.pageUrl);
        await page.waitForFunction(
          () => {
            const audioType = document.querySelector('#audio-type')?.textContent ?? '';
            const error = document.querySelector('#player-message');
            const errorVisible = error && !error.hidden;
            const ready = audioType && !audioType.startsWith('Audio wird geprüft');
            return ready || errorVisible;
          },
          null,
          { timeout: 45_000 },
        );

        const prePlayError = await page.locator('#player-message').isVisible()
          ? (await page.locator('#player-message').textContent())?.trim()
          : '';
        if (prePlayError) throw new Error(prePlayError);

        const audioTypeText = (await page.locator('#audio-type').textContent())?.trim() ?? '';
        const state = await page.evaluate(() => window.__HM_TEST__?.getState() ?? null);
        const adTrackSelected =
          state?.selection?.status === 'ad-selected' &&
          state?.selection?.adEvidence !== 'none' &&
          audioTypeText === 'Audiodeskription';
        report.checks.playback.selectionLabel = audioTypeText || null;
        report.checks.playback.adEvidence = state?.selection?.adEvidence ?? null;
        report.checks.playback.adTrackSelected = adTrackSelected;
        if (!adTrackSelected) {
          errors.push(
            `Live ${target.source} playback did not select an AD track (${sanitizeError(
              audioTypeText || 'no selection',
            )}).`,
          );
        }

        await page.waitForTimeout(1500);
        if (adPlaylistUrl) {
          report.checks.playback.adPlaylistRequested = requests.includes(adPlaylistUrl);
          if (!report.checks.playback.adPlaylistRequested) {
            errors.push('The live AD audio playlist was not requested by the browser.');
          }
        }

        await page.locator('#play-toggle').click();
        const started = Date.now();
        let secondsPlayed = 0;
        while (Date.now() - started < 30_000) {
          secondsPlayed = await page.locator('#media').evaluate((video) => video.currentTime);
          if (secondsPlayed >= 2.2) break;
          await page.waitForTimeout(300);
        }
        report.checks.playback.secondsPlayed = Math.round(secondsPlayed * 10) / 10;
        report.checks.playback.timeAdvanced = secondsPlayed >= 2;
        if (!report.checks.playback.timeAdvanced) {
          errors.push('Live playback time did not advance by two seconds.');
        }

        const playbackError = await page.locator('#player-message').isVisible()
          ? (await page.locator('#player-message').textContent())?.trim()
          : '';
        if (playbackError) {
          report.checks.playback.playbackError = sanitizeError(playbackError);
          errors.push(`Live playback error: ${sanitizeError(playbackError)}`);
        }
      } catch (error) {
        const message = sanitizeError(error);
        report.checks.playback.playbackError = message;
        errors.push(`Live playback failed: ${message}`);
      }
    } else {
      errors.push('No live ZDF or KiKA HLS stream was available for playback.');
    }
  } catch (error) {
    errors.push(sanitizeError(error));
  } finally {
    try {
      await browser?.close();
    } catch {
      // Ignore browser cleanup errors.
    }
    try {
      await server?.close();
    } catch {
      // Ignore server cleanup errors.
    }
  }

  report.ok = errors.length === 0;
  const artifactsDir = path.join(root, 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  const reportPath = path.join(artifactsDir, 'live-smoke-report.json');
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    console.error('Live smoke failed. Report written to artifacts/live-smoke-report.json.');
    process.exitCode = 1;
  } else {
    console.log('Live smoke passed. Report written to artifacts/live-smoke-report.json.');
  }
}

await main();
