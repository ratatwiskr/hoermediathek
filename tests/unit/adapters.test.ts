import { describe, expect, it } from 'vitest';
import { AD_EVIDENCE, AD_STATUS } from '../../src/core/ad-status.js';
import {
  fetchZdfDocument,
  parseZdfDocument,
  zdfDocumentIdFromUrl,
} from '../../src/core/zdf.js';
import {
  fetchKikaAssets,
  fetchKikaChannel,
  kikaVideoIdFromUrl,
  parseAudiotrackLabels,
  parseKikaAssets,
  parseKikaChannel,
  resolveKikaPlayback,
} from '../../src/core/kika.js';
import {
  buildMvwQuery,
  fetchMvwSearch,
  hasMvwAdHint,
  mapMvwSource,
  parseMvwResponse,
  resolveMvwPlaybackPlan,
} from '../../src/core/mediathekview.js';
import { readFixtureJson, readFixtureText } from './fixture.js';

const zdfFixture = readFixtureJson<any>('zdf/futura-die-last-der-luegen-2026-12-29.json');
const kikaChannelFixture = readFixtureJson<any>('kika/ackley-videos-mit-hoerfassung-2026-12-29.json');
const kikaAssetsFixture = readFixtureJson<any>('kika/assets-peterchens-mondfahrt-2026-12-29.json');
const kikaAdManifest = readFixtureText('kika/hls/master-ad-hoerfassung-2026-12-29.m3u8');
const kikaStandardManifest = readFixtureText('kika/hls/master-standard-2026-12-29.m3u8');
const mvwFixture = readFixtureJson<any>('mediathekview/query-ad-and-standard-2026-12-29.json');

describe('ZDF adapter', () => {
  it('derives a document id only from zdf.de URLs', () => {
    expect(
      zdfDocumentIdFromUrl(
        'https://www.zdf.de/video/serien/inspector-barnaby-104/die-last-der-luegen-100',
      ),
    ).toBe('die-last-der-luegen-100');
    expect(
      zdfDocumentIdFromUrl(
        'https://www.zdf.de/kinder/maerchenperlen/hoerfassung-die-goldene-gans-102.html',
      ),
    ).toBe('hoerfassung-die-goldene-gans-102');
    expect(zdfDocumentIdFromUrl('https://www.zdfheute.de/sport/skispringen-100.html')).toBeNull();
    expect(zdfDocumentIdFromUrl('not a url')).toBeNull();
  });

  it('resolves the Futura fixture to a separate AD HLS stream with class evidence', () => {
    const result = parseZdfDocument(zdfFixture);
    expect(result).not.toBeNull();
    if (!result) return;

    expect(result.mediaItem.source).toBe('zdf');
    expect(result.mediaItem.id).toBe('die-last-der-luegen-100');
    expect(result.mediaItem.title).toBe('Die Last der Lügen');
    expect(result.mediaItem.series).toBe('Inspector Barnaby');
    expect(result.mediaItem.episode).toBe('S23/E02');
    expect(result.mediaItem.durationSeconds).toBe(5342);
    expect(result.mediaItem.publicUrl).toBe(
      'https://www.zdf.de/video/serien/inspector-barnaby-104/die-last-der-luegen-100',
    );
    expect(result.mediaItem.adStatus).toBe(AD_STATUS.SEPARATE_AD_TRACK);

    const adTrack = result.audioTracks.find((track) => track.isAudioDescription);
    expect(adTrack).toBeTruthy();
    expect(adTrack?.label).toBe('Audiodeskription');
    expect(adTrack?.language).toBe('deu');
    expect(result.audioTracks.map((track) => track.isAudioDescription)).toEqual([
      false,
      false,
      true,
    ]);

    expect(result.playback.kind).toBe('hls');
    expect(result.playback.isAdStream).toBe(true);
    expect(result.playback.streamClass).toBe('ad');
    expect(result.playback.streamUrl).toMatch(/hls-ad\.m3u8\?audiotrack=0:deu:Audiodeskription/);
    expect(result.playback.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_CLASS);
    expect(result.playback.streams.some((stream) => stream.isHls && stream.isAudioDescription)).toBe(
      true,
    );
    expect(
      result.playback.streams.some((stream) => !stream.isHls && stream.isAudioDescription),
    ).toBe(true);
  });

  it('keeps a document without class=ad unverified and uses the main stream', () => {
    const noAdFixture = {
      document: {
        ...zdfFixture.document,
        formitaeten: zdfFixture.document.formitaeten.filter(
          (format: { class?: string }) => format.class !== 'ad',
        ),
      },
    };
    const result = parseZdfDocument(noAdFixture);
    expect(result?.mediaItem.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(result?.playback.isAdStream).toBe(false);
    expect(result?.playback.streamClass).toBe('main');
    expect(result?.playback.adEvidence).toBe(AD_EVIDENCE.NONE);
    expect(result?.audioTracks.some((track) => track.isAudioDescription)).toBe(false);
    expect(result?.playback.streamUrl).toMatch(/hls-main\.m3u8/);
  });

  it('uses the Futura endpoint and degrades on 404', async () => {
    let requestedUrl = '';
    const okFetch = (async (url: RequestInfo | URL) => {
      requestedUrl = String(url);
      return { ok: true, json: async () => zdfFixture } as Response;
    }) as typeof fetch;
    const doc = await fetchZdfDocument(
      'https://www.zdf.de/video/serien/inspector-barnaby-104/die-last-der-luegen-100',
      { fetchImpl: okFetch },
    );
    expect(requestedUrl).toBe(
      'https://zdf-prod-futura.zdf.de/mediathekV2/document/die-last-der-luegen-100',
    );
    expect(doc?.id).toBe('die-last-der-luegen-100');

    const missing = await fetchZdfDocument('hoerfassung-die-goldene-gans-102', {
      fetchImpl: (async () => ({ ok: false, status: 404 })) as unknown as typeof fetch,
    });
    expect(missing).toBeNull();

    const invalid = await fetchZdfDocument('https://example.com/video/foo-100', {
      fetchImpl: (async () => {
        throw new Error('should not be called');
      }) as unknown as typeof fetch,
    });
    expect(invalid).toBeNull();
  });
});

describe('KiKA adapter', () => {
  it('exposes AD entries as separate Hörfassungen from videoDetails metadata', () => {
    const items = parseKikaChannel(kikaChannelFixture);
    expect(items).toHaveLength(2);
    const first = items[0];
    expect(first.id).toBe('peterchens-mondfahrt-als-hoerfilm-100');
    expect(first.title).toBe('Peterchens Mondfahrt (AD)');
    expect(first.source).toBe('kika');
    expect(first.durationSeconds).toBe(4638);
    expect(first.adStatus).toBe(AD_STATUS.SEPARATE_HOERFILM);
    expect(first.publicUrl).toBe(
      'https://www.kika.de/filme/videos/audiodeskription/peterchens-mondfahrt-als-hoerfilm-100',
    );
  });

  it('does not mark a title-only teaser as AD content', () => {
    const items = parseKikaChannel({
      plusContent: [
        {
          teasers: [
            {
              id: 'only-title-100',
              title: 'Etwas mit Audiodeskription im Titel',
              urlPath: '/sendungen/audiodeskription',
              videoDetails: { videoType: 'content', hasAdVideo: false },
            },
          ],
        },
      ],
    });
    expect(items[0]?.adStatus).toBe(AD_STATUS.UNVERIFIED);
  });

  it('resolves the HLS master, MP4 fallback and audiotrack hint', () => {
    const info = parseKikaAssets(kikaAssetsFixture);
    expect(info.hlsUrl).toMatch(
      /master\.m3u8\?audiotrack=0:deu:Audiodeskription,1:deu:TV%20Ton/,
    );
    expect(info.mp4Url).toMatch(/1280x720\.mp4$/);
    expect(info.mp4Streams).toHaveLength(3);
    expect(info.subtitleUrl).toBe('https://media.example/kika/peterchens-mondfahrt/webvtt');

    const labels = parseAudiotrackLabels(info.hlsUrl);
    expect(
      labels.map((track) => [track.label, track.language, track.isAudioDescription]),
    ).toEqual([
      ['Audiodeskription', 'deu', true],
      ['TV Ton', 'deu', false],
    ]);
    expect(info.audioTracksHint[0]?.isDefault).toBe(true);
  });

  it('uses manifest audio tracks and records source entry evidence', () => {
    const teaser = kikaChannelFixture.plusContent[0].teasers[0];
    const result = resolveKikaPlayback({
      teaser,
      assets: kikaAssetsFixture,
      manifestText: kikaAdManifest,
    });
    expect(result.mediaItem.adStatus).toBe(AD_STATUS.SEPARATE_HOERFILM);
    expect(result.playback.kind).toBe('hls');
    expect(result.playback.isAdStream).toBe(true);
    expect(result.playback.adRenditionIndex).toBe(0);
    expect(result.playback.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_ENTRY);
    expect(result.audioTracks).toHaveLength(2);
    expect(result.audioTracks[0]?.label).toBe('Audiodeskription');
    expect(result.audioTracks[0]?.isAudioDescription).toBe(true);
    expect(result.audioTracks[0]?.isDefault).toBe(true);
    expect(result.audioTracks[1]?.label).toBe('TV Ton');
  });

  it('marks a standard entry with an AD manifest as separate-ad-track and a standard manifest unverified', () => {
    const standardTeaser = {
      id: 'standard-example-100',
      title: 'Standard episode',
      urlPath: '/sendungen/standard',
      videoDetails: { videoType: 'content', hasAdVideo: false, durationInSeconds: 120 },
    };

    const withAdManifest = resolveKikaPlayback({
      teaser: standardTeaser,
      assets: kikaAssetsFixture,
      manifestText: kikaAdManifest,
    });
    expect(withAdManifest.mediaItem.adStatus).toBe(AD_STATUS.SEPARATE_AD_TRACK);
    expect(withAdManifest.playback.adEvidence).toBe(AD_EVIDENCE.MANIFEST_LABEL);

    const withoutAdManifest = resolveKikaPlayback({
      teaser: standardTeaser,
      assets: kikaAssetsFixture,
      manifestText: kikaStandardManifest,
    });
    expect(withoutAdManifest.mediaItem.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(withoutAdManifest.playback.isAdStream).toBe(false);
    expect(withoutAdManifest.playback.adEvidence).toBe(AD_EVIDENCE.NONE);
    expect(withoutAdManifest.audioTracks).toHaveLength(1);
    expect(withoutAdManifest.audioTracks[0]?.isAudioDescription).toBe(false);
  });

  it('uses the expected endpoints and degrades on 404', async () => {
    expect(
      kikaVideoIdFromUrl(
        'https://www.kika.de/said-und-anna/videos/audiodeskription/patient-folge--hoerfassung-102',
      ),
    ).toBe('patient-folge--hoerfassung-102');
    expect(kikaVideoIdFromUrl('https://www.zdf.de/video/foo-100')).toBeNull();

    let requestedUrl = '';
    const assets = await fetchKikaAssets('peterchens-mondfahrt-als-hoerfilm-100', {
      fetchImpl: (async (url: RequestInfo | URL) => {
        requestedUrl = String(url);
        return { ok: true, json: async () => kikaAssetsFixture } as Response;
      }) as typeof fetch,
    });
    expect(requestedUrl).toBe(
      'https://www.kika.de/_next-api/proxy/v1/videos/peterchens-mondfahrt-als-hoerfilm-100/assets?platform=kikade',
    );
    expect(assets?.assets).toHaveLength(4);

    const missing = await fetchKikaAssets('patient-folge--hoerfassung-102', {
      fetchImpl: (async () => ({ ok: false, status: 404 })) as unknown as typeof fetch,
    });
    expect(missing).toBeNull();

    const channel = await fetchKikaChannel({
      fetchImpl: (async () => ({ ok: true, json: async () => kikaChannelFixture })) as unknown as typeof fetch,
    });
    expect(channel).toHaveLength(2);
  });
});

describe('MediathekViewWeb adapter', () => {
  it('groups same-field terms as OR and channels as AND', () => {
    const body = buildMvwQuery({
      terms: ['Audiodeskription', 'Hörfilm', 'Hörfassung'],
      channels: ['ZDF', 'KiKA'],
      size: 30,
      offset: 15,
      durationMin: 60,
    });
    expect(body.queries).toHaveLength(5);
    expect(body.queries.slice(0, 3)).toEqual([
      { fields: ['topic', 'title'], query: 'Audiodeskription' },
      { fields: ['topic', 'title'], query: 'Hörfilm' },
      { fields: ['topic', 'title'], query: 'Hörfassung' },
    ]);
    expect(body.queries.slice(3)).toEqual([
      { fields: ['channel'], query: 'ZDF' },
      { fields: ['channel'], query: 'KiKA' },
    ]);
    expect(body.size).toBe(30);
    expect(body.offset).toBe(15);
    expect(body.sortBy).toBe('filmlisteTimestamp');
    expect(body.sortOrder).toBe('desc');
    expect(body.future).toBe(false);
    expect(body.duration_min).toBe(60);
    expect('duration_max' in body).toBe(false);
  });

  it('maps ZDF variants, KiKA and other channels', () => {
    expect(mapMvwSource('ZDF')).toBe('zdf');
    expect(mapMvwSource('ZDF-tivi')).toBe('zdf');
    expect(mapMvwSource('ZDFneo')).toBe('zdf');
    expect(mapMvwSource('KiKA')).toBe('kika');
    expect(mapMvwSource('ARD')).toBe('mediathekview');
    expect(mapMvwSource('')).toBe('mediathekview');
  });

  it('keeps all fixture results unverified and shows title hints separately', () => {
    const items = parseMvwResponse(mvwFixture);
    expect(items).toHaveLength(3);
    expect(items[0]?.title).toBe('Patient (Hörfassung)');
    expect(items[0]?.source).toBe('kika');
    expect(items[0]?.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(hasMvwAdHint(items[0]!)).toBe(true);

    expect(items[1]?.title).toBe('Hörfassung: Die goldene Gans');
    expect(items[1]?.source).toBe('zdf');
    expect(items[1]?.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(hasMvwAdHint(items[1]!)).toBe(true);

    expect(items[2]?.title).toBe(
      'DSV-Adler historisch schlecht: "Keine einfache Zeit für uns"',
    );
    expect(items[2]?.source).toBe('zdf');
    expect(items[2]?.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(hasMvwAdHint(items[2]!)).toBe(false);
  });

  it('selects source adapters with progressive fallback', () => {
    const items = parseMvwResponse(mvwFixture);
    expect(resolveMvwPlaybackPlan(items[0])).toEqual({
      strategy: 'kika-assets',
      videoId: 'patient-folge--hoerfassung-102',
      fallbackUrl:
        'https://swr-pd.ard-mcdn.de/kindernetz/geo/de/sendungen/said-und-anna/2047124.audio_description.xl.mp4',
    });
    expect(resolveMvwPlaybackPlan(items[1])).toEqual({
      strategy: 'zdf-futura',
      documentId: 'hoerfassung-die-goldene-gans-102',
      fallbackUrl:
        'https://rodlzdf-a.akamaihd.net/none/tivi/16/12/161204_die_goldene_gans_ad_rhf/8/161204_die_goldene_gans_ad_rhf_2328k_p35v13.mp4',
    });
    expect(resolveMvwPlaybackPlan(items[2])).toEqual({
      strategy: 'progressive',
      url: 'https://nrodlzdf-a.akamaihd.net/de/zdf/26/12/261229_tournee_auftakt_mitter_spo/1/261229_tournee_auftakt_mitter_spo_3360k_p36v17.mp4',
    });
    expect(
      resolveMvwPlaybackPlan({ publicUrl: 'https://example.com/x', streamUrl: null }),
    ).toEqual({ strategy: 'unavailable' });
  });

  it('posts JSON and degrades on server errors', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const results = await fetchMvwSearch(
      { terms: ['Hörfassung'], channels: ['ZDF'], size: 5 },
      {
        fetchImpl: (async (url: RequestInfo | URL, init?: RequestInit) => {
          requests.push({ url: String(url), init });
          return { ok: true, json: async () => mvwFixture } as Response;
        }) as typeof fetch,
      },
    );
    expect(requests[0]?.url).toBe('https://mediathekviewweb.de/api/query');
    expect(requests[0]?.init?.method).toBe('POST');
    expect(new Headers(requests[0]?.init?.headers).get('content-type')).toBe(
      'text/plain;charset=UTF-8',
    );
    expect(results).toHaveLength(3);
    const sent = JSON.parse(String(requests[0]?.init?.body));
    expect(sent.queries).toEqual([
      { fields: ['topic', 'title'], query: 'Hörfassung' },
      { fields: ['channel'], query: 'ZDF' },
    ]);

    const failed = await fetchMvwSearch(
      { terms: ['Hörfassung'] },
      {
        fetchImpl: (async () => ({ ok: false, status: 500 })) as unknown as typeof fetch,
      },
    );
    expect(failed).toBeNull();
  });
});
