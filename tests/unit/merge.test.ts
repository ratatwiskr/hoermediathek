import { describe, expect, it } from 'vitest';
import { AD_EVIDENCE, AD_STATUS } from '../../src/core/ad-status.js';
import {
  audioLabelFor,
  canMergeItems,
  extractEpisode,
  mergeMediaItems,
  mergeKey,
  normalizeTitleForMerge,
  orderVariants,
  planProvesAd,
} from '../../src/core/merge.js';
import { parseMvwResponse } from '../../src/core/mediathekview.js';
import type { MediaItem, PlaybackPlan } from '../../src/core/types.js';
import { readFixtureJson } from './fixture.js';

function item(overrides: Partial<MediaItem> & Pick<MediaItem, 'title'>): MediaItem {
  return {
    id: overrides.id ?? overrides.title,
    source: overrides.source ?? 'zdf',
    publicUrl: overrides.publicUrl ?? 'https://www.zdf.de/video/test-100',
    adStatus: overrides.adStatus ?? AD_STATUS.UNVERIFIED,
    ...overrides,
  };
}

describe('duplicate merging', () => {
  it('lower-cases titles and removes prefix, suffix, combined and extra AD markers', () => {
    expect(normalizeTitleForMerge('Hörfassung: Die goldene Gans')).toBe('die goldene gans');
    expect(normalizeTitleForMerge('Patient (Hörfassung)')).toBe('patient');
    expect(normalizeTitleForMerge('Hörfassung: Warmes Bier geht nicht (Audiodeskription)')).toBe(
      'warmes bier geht nicht',
    );
    expect(normalizeTitleForMerge('Film (Hörfilm)')).toBe('film');
    expect(normalizeTitleForMerge('Doku (Audiodeskription) (Gebärdensprache)')).toBe(
      'doku (gebärdensprache)',
    );
    expect(normalizeTitleForMerge('   ')).toBe('');
  });

  it('requires the same series and normalized title', () => {
    expect(
      mergeKey({ series: 'SOKO München', title: 'Hörfassung: Warmes Bier geht nicht' }),
    ).toBe(mergeKey({ series: 'soko münchen', title: 'Warmes Bier geht nicht (Audiodeskription)' }));
      expect(mergeKey({ series: 'SOKO München', title: 'Anderer Titel' })).not.toBe(
        mergeKey({ series: 'SOKO München', title: 'Warmes Bier geht nicht' }),
      );
    expect(mergeKey({ series: '', title: '' })).toBeNull();
  });

  it('merges only when lengths differ by at most 60 seconds', () => {
    const base = item({ title: 'Titel (Hörfassung)', series: 'Reihe', durationSeconds: 100 });
    expect(canMergeItems(base, item({ title: 'Titel', series: 'Reihe', durationSeconds: 160 }))).toBe(
      true,
    );
    expect(canMergeItems(base, item({ title: 'Titel', series: 'Reihe', durationSeconds: 161 }))).toBe(
      false,
    );
    expect(canMergeItems(base, item({ title: 'Titel', series: 'Reihe' }))).toBe(false);
  });

  it('does not merge different episodes or when one episode is unknown', () => {
    const base = item({
      title: 'Titel (Hörfassung)',
      series: 'Reihe',
      durationSeconds: 100,
      episode: 'S01/E01',
    });
    expect(
      canMergeItems(base, item({ title: 'Titel', series: 'Reihe', durationSeconds: 100, episode: 'S01/E01' })),
    ).toBe(true);
    expect(
      canMergeItems(base, item({ title: 'Titel', series: 'Reihe', durationSeconds: 100, episode: 'S01/E02' })),
    ).toBe(false);
    expect(canMergeItems(base, item({ title: 'Titel', series: 'Reihe', durationSeconds: 100 }))).toBe(
      false,
    );
    expect(extractEpisode({ title: '226. Miese Nummer (Hörfassung)' })).toBe('e226');
    expect(extractEpisode({ title: 'Die Last der Lügen (S23/E02) (Audiodeskription)' })).toBe(
      's23/e2',
    );
    expect(extractEpisode({ title: 'Folge 7' })).toBe('e7');
  });

  it('merges both title patterns and keeps the first row place across pages', () => {
    const page1 = parseMvwResponse(
      readFixtureJson('mediathekview/query-duplicates-page-1-2026-12-30.json'),
    );
    const page2 = parseMvwResponse(
      readFixtureJson('mediathekview/query-duplicates-page-2-2026-12-30.json'),
    );
    const rows = mergeMediaItems([...page1, ...page2]);

    expect(page1).toHaveLength(30);
    expect(rows).toHaveLength(31);
    expect(rows[0]?.primary.title).toBe('Hörfassung: Warmes Bier geht nicht');
    expect(rows[0]?.variants.map((variant) => variant.title)).toEqual([
      'Hörfassung: Warmes Bier geht nicht',
      'Warmes Bier geht nicht (Audiodeskription)',
    ]);
    expect(rows[1]?.primary.title).toBe('226. Miese Nummer (Hörfassung)');
    expect(rows[1]?.variants.map((variant) => variant.title)).toEqual([
      '226. Miese Nummer (Hörfassung)',
      '226. Miese Nummer (Audiodeskription)',
    ]);
    expect(rows[30]?.primary.title).toBe('Hörfassung: Fahrrad');
  });

  it('keeps unsure rows separate', () => {
    const rows = mergeMediaItems([
      item({ id: 'a', title: 'Film (Hörfassung)', series: 'Kino', durationSeconds: 5000 }),
      item({ id: 'b', title: 'Hörfassung: Film', series: 'Kino', durationSeconds: 5100 }),
      item({ id: 'c', title: 'Andere Serie', series: 'Kino', durationSeconds: 5000 }),
    ]);
    expect(rows).toHaveLength(3);
  });

  it('orders variants with AD hints first, then others, newest first', () => {
    const normalNew = item({ id: 'n1', title: 'Film', publishedAt: 300 });
    const normalOld = item({ id: 'n2', title: 'Film', publishedAt: 100 });
    const hintNew = item({ id: 'a1', title: 'Hörfassung: Film', publishedAt: 200 });
    const hintOld = item({ id: 'a2', title: 'Film (Hörfassung)', publishedAt: 50 });
    expect(orderVariants([normalOld, hintOld, normalNew, hintNew]).map((entry) => entry.id)).toEqual([
      'a1',
      'a2',
      'n1',
      'n2',
    ]);
  });

  it('returns the three simple audio labels', () => {
    expect(audioLabelFor({ provenAd: true, adTitleHint: false })).toBe('Audiodeskription');
    expect(audioLabelFor({ provenAd: false, adTitleHint: false })).toBe('Normalton');
    expect(audioLabelFor({ provenAd: false, adTitleHint: true })).toBe(
      'Audiodeskription nicht bestätigt',
    );
  });

  it('only treats positive evidence with a usable AD track as proven', () => {
    const base: Pick<PlaybackPlan, 'kind' | 'adEvidence' | 'manifestAudioRenditions'> = {
      kind: 'hls',
      adEvidence: AD_EVIDENCE.NONE,
      manifestAudioRenditions: [],
    };
    expect(planProvesAd(base)).toBe(false);
    expect(
      planProvesAd({
        ...base,
        adEvidence: AD_EVIDENCE.SOURCE_AD_CLASS,
        manifestAudioRenditions: [
          {
            index: 0,
            groupId: 'audio0',
            name: 'Audiodeskription',
            language: 'de',
            default: false,
            autoselect: false,
            channels: '2',
            characteristics: '',
            uri: 'audio/ad.m3u8',
            isAudioDescription: true,
          },
        ],
      }),
    ).toBe(true);
    expect(
      planProvesAd({
        kind: 'progressive',
        adEvidence: AD_EVIDENCE.SOURCE_AD_ENTRY,
        manifestAudioRenditions: [],
      }),
    ).toBe(true);
    expect(
      planProvesAd({
        kind: 'hls',
        adEvidence: AD_EVIDENCE.SOURCE_AD_ENTRY,
        manifestAudioRenditions: [],
      }),
    ).toBe(false);
  });
});
