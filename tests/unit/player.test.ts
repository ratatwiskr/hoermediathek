import { describe, expect, it } from 'vitest';
import { AD_EVIDENCE, AD_STATUS } from '../../src/core/ad-status.js';
import { parseZdfDocument } from '../../src/core/zdf.js';
import { resolveKikaPlayback } from '../../src/core/kika.js';
import {
  attachAdTrackSelection,
  HLS_MANIFEST_PARSED_EVENT,
  type AdSelectionWithManifest,
} from '../../src/core/player.js';
import type { HlsLikePlayer } from '../../src/core/types.js';
import { readFixtureJson, readFixtureText } from './fixture.js';

function createMockHls(audioTracks: NonNullable<HlsLikePlayer['audioTracks']>, initial = 0) {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    audioTracks,
    audioTrack: initial as number | null,
    on(eventName: string, handler: (...args: unknown[]) => void) {
      const list = handlers.get(eventName) ?? [];
      list.push(handler);
      handlers.set(eventName, list);
    },
    emit(eventName: string) {
      for (const handler of handlers.get(eventName) ?? []) handler();
    },
  };
}

const zdfFixture = readFixtureJson<any>('zdf/futura-die-last-der-luegen-2026-12-29.json');
const zdfMainManifest = readFixtureText('zdf/hls/master-main-2026-12-29.m3u8');
const zdfAdManifest = readFixtureText('zdf/hls/master-ad-2026-12-29.m3u8');
const zdfStandardManifest = readFixtureText('zdf/hls/master-standard-2026-12-29.m3u8');
const kikaChannelFixture = readFixtureJson<any>('kika/ackley-videos-mit-hoerfassung-2026-12-29.json');
const kikaAssetsFixture = readFixtureJson<any>('kika/assets-peterchens-mondfahrt-2026-12-29.json');
const kikaAdManifest = readFixtureText('kika/hls/master-ad-hoerfassung-2026-12-29.m3u8');
const kikaStandardManifest = readFixtureText('kika/hls/master-standard-2026-12-29.m3u8');

describe('player MANIFEST_PARSED handling', () => {
  it('selects Audiodeskription for a ZDF main master and records evidence', () => {
    const parsed = parseZdfDocument(zdfFixture);
    expect(parsed?.mediaItem.adStatus).toBe(AD_STATUS.SEPARATE_AD_TRACK);
    expect(parsed?.playback.isAdStream).toBe(true);
    expect(parsed?.playback.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_CLASS);

    const mockHls = createMockHls(
      [
        { name: 'TV Ton', lang: 'de' },
        { name: 'Originalton englisch', lang: 'en' },
        { name: 'Audiodeskription', lang: 'de' },
      ],
      0,
    );
    const observed: AdSelectionWithManifest[] = [];
    const handler = attachAdTrackSelection(mockHls, zdfMainManifest, {
      sourceEvidence: AD_EVIDENCE.SOURCE_AD_CLASS,
      onResult: (result) => {
        observed.push(result);
      },
    });
    expect(typeof handler).toBe('function');
    expect(mockHls.audioTrack).toBe(0);

    mockHls.emit(HLS_MANIFEST_PARSED_EVENT);

    expect(mockHls.audioTrack).toBe(2);
    expect(observed[0]?.status).toBe('ad-selected');
    expect(observed[0]?.selectedName).toBe('Audiodeskription');
    expect(observed[0]?.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_CLASS);
    expect(observed[0]?.manifest?.adRenditionIndex).toBe(2);
  });

  it('selects the default Audiodeskription at index 0 for a ZDF AD master', () => {
    const mockHls = createMockHls(
      [
        { name: 'Audiodeskription', lang: 'de' },
        { name: 'TV Ton', lang: 'de' },
        { name: 'Originalton englisch', lang: 'en' },
      ],
      1,
    );
    const observed: AdSelectionWithManifest[] = [];
    attachAdTrackSelection(mockHls, zdfAdManifest, {
      sourceEvidence: AD_EVIDENCE.SOURCE_AD_CLASS,
      onResult: (result) => {
        observed.push(result);
      },
    });
    mockHls.emit(HLS_MANIFEST_PARSED_EVENT);
    expect(mockHls.audioTrack).toBe(0);
    expect(observed[0]?.status).toBe('ad-selected');
    expect(observed[0]?.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_CLASS);
  });

  it('falls back to standard audio for a ZDF stream without class=ad', () => {
    const noAdFixture = {
      document: {
        ...zdfFixture.document,
        formitaeten: zdfFixture.document.formitaeten.filter(
          (format: { class?: string }) => format.class !== 'ad',
        ),
      },
    };
    const parsed = parseZdfDocument(noAdFixture);
    expect(parsed?.mediaItem.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(parsed?.playback.isAdStream).toBe(false);
    expect(parsed?.playback.adEvidence).toBe(AD_EVIDENCE.NONE);

    const mockHls = createMockHls([{ name: 'TV Ton', lang: 'de' }], 0);
    const observed: AdSelectionWithManifest[] = [];
    attachAdTrackSelection(mockHls, zdfStandardManifest, {
      onResult: (result) => {
        observed.push(result);
      },
    });
    mockHls.emit(HLS_MANIFEST_PARSED_EVENT);
    expect(observed[0]?.status).toBe('standard-fallback');
    expect(observed[0]?.adAvailable).toBe(false);
    expect(observed[0]?.adEvidence).toBe(AD_EVIDENCE.NONE);
  });

  it('selects Audiodeskription for a KiKA AD entry and records entry evidence', () => {
    const teaser = kikaChannelFixture.plusContent[0].teasers[0];
    const parsed = resolveKikaPlayback({
      teaser,
      assets: kikaAssetsFixture,
      manifestText: kikaAdManifest,
    });
    expect(parsed.mediaItem.adStatus).toBe(AD_STATUS.SEPARATE_HOERFILM);
    expect(parsed.playback.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_ENTRY);

    const mockHls = createMockHls(
      [
        { name: 'Audiodeskription', lang: 'de' },
        { name: 'TV Ton', lang: 'de' },
      ],
      1,
    );
    const observed: AdSelectionWithManifest[] = [];
    attachAdTrackSelection(mockHls, kikaAdManifest, {
      sourceEvidence: AD_EVIDENCE.SOURCE_AD_ENTRY,
      onResult: (result) => {
        observed.push(result);
      },
    });
    mockHls.emit(HLS_MANIFEST_PARSED_EVENT);
    expect(mockHls.audioTrack).toBe(0);
    expect(observed[0]?.status).toBe('ad-selected');
    expect(observed[0]?.selectedName).toBe('Audiodeskription');
    expect(observed[0]?.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_ENTRY);
  });

  it('never claims AD for a standard KiKA manifest', () => {
    const standardTeaser = {
      id: 'standard-example-100',
      title: 'Standard episode',
      urlPath: '/sendungen/standard',
      videoDetails: { videoType: 'content', hasAdVideo: false },
    };
    const parsed = resolveKikaPlayback({
      teaser: standardTeaser,
      assets: kikaAssetsFixture,
      manifestText: kikaStandardManifest,
    });
    expect(parsed.mediaItem.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(parsed.playback.adEvidence).toBe(AD_EVIDENCE.NONE);

    const mockHls = createMockHls([{ name: 'TV Ton', lang: 'de' }], 0);
    const observed: AdSelectionWithManifest[] = [];
    attachAdTrackSelection(mockHls, kikaStandardManifest, {
      onResult: (result) => {
        observed.push(result);
      },
    });
    mockHls.emit(HLS_MANIFEST_PARSED_EVENT);
    expect(observed[0]?.status).toBe('standard-fallback');
    expect(observed[0]?.adAvailable).toBe(false);
    expect(observed[0]?.adEvidence).toBe(AD_EVIDENCE.NONE);
  });
});
