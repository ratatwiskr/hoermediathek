import { describe, expect, it } from 'vitest';
import {
  applyAdAudioSelection,
  buildAudioSelection,
  evidenceForRendition,
  findAdTrackIndex,
  isAdAudioLabel,
  parseAttributeList,
  parseMasterPlaylist,
} from '../../src/core/hls-playlist.js';
import { AD_EVIDENCE } from '../../src/core/ad-status.js';
import { readFixtureText } from './fixture.js';

const zdfMain = parseMasterPlaylist(readFixtureText('zdf/hls/master-main-2026-12-29.m3u8'));
const zdfAd = parseMasterPlaylist(readFixtureText('zdf/hls/master-ad-2026-12-29.m3u8'));
const kikaAd = parseMasterPlaylist(readFixtureText('kika/hls/master-ad-hoerfassung-2026-12-29.m3u8'));
const kikaStandard = parseMasterPlaylist(readFixtureText('kika/hls/master-standard-2026-12-29.m3u8'));
const characteristics = parseMasterPlaylist(readFixtureText('hls/master-characteristics-2026-12-29.m3u8'));

describe('HLS attribute parsing', () => {
  it('keeps quoted commas and equals signs', () => {
    const attrs = parseAttributeList(
      'TYPE=AUDIO,GROUP-ID="audio0",NAME="Audiodeskription",LANGUAGE="de",URI="https://media.example/a,b.m3u8?audiotrack=0:deu:Audiodeskription,1:deu:TV%20Ton"',
    );
    expect(attrs.TYPE).toBe('AUDIO');
    expect(attrs['GROUP-ID']).toBe('audio0');
    expect(attrs.NAME).toBe('Audiodeskription');
    expect(attrs.URI).toBe(
      'https://media.example/a,b.m3u8?audiotrack=0:deu:Audiodeskription,1:deu:TV%20Ton',
    );
  });
});

describe('HLS master fixtures', () => {
  it('ZDF main master exposes TV, original and AD labels', () => {
    expect(zdfMain.audioRenditions).toHaveLength(3);
    expect(zdfMain.audioRenditions.map((track) => track.name)).toEqual([
      'TV Ton',
      'Originalton englisch',
      'Audiodeskription',
    ]);
    expect(zdfMain.audioRenditions.map((track) => track.isAudioDescription)).toEqual([
      false,
      false,
      true,
    ]);
    expect(zdfMain.adRenditionIndex).toBe(2);
    expect(zdfMain.adEvidence).toBe(AD_EVIDENCE.MANIFEST_LABEL);
    expect(zdfMain.variants).toHaveLength(2);
    expect(zdfMain.variants[0].audioGroup).toBe('audio0');
    expect(zdfMain.variants[0].resolution).toBe('640x360');
  });

  it('ZDF AD master defaults to Audiodeskription', () => {
    expect(zdfAd.audioRenditions.map((track) => track.name)).toEqual([
      'Audiodeskription',
      'TV Ton',
      'Originalton englisch',
    ]);
    expect(zdfAd.adRenditionIndex).toBe(0);
    expect(zdfAd.audioRenditions[0].default).toBe(true);
    expect(zdfAd.audioRenditions[0].autoselect).toBe(true);
  });

  it('KiKA AD master exposes Audiodeskription first and TV Ton second', () => {
    expect(kikaAd.audioRenditions.map((track) => track.name)).toEqual([
      'Audiodeskription',
      'TV Ton',
    ]);
    expect(kikaAd.audioRenditions.map((track) => track.isAudioDescription)).toEqual([true, false]);
    expect(kikaAd.adRenditionIndex).toBe(0);
    expect(kikaAd.audioRenditions[0].default).toBe(true);
    expect(kikaAd.adEvidence).toBe(AD_EVIDENCE.MANIFEST_LABEL);
  });

  it('standard master has no AD rendition and no evidence', () => {
    expect(kikaStandard.audioRenditions).toHaveLength(1);
    expect(kikaStandard.audioRenditions[0].isAudioDescription).toBe(false);
    expect(kikaStandard.adRenditionIndex).toBe(-1);
    expect(kikaStandard.adEvidence).toBe(AD_EVIDENCE.NONE);
  });

  it('RFC 8216 CHARACTERISTICS marks AD even when the track name is neutral', () => {
    expect(characteristics.audioRenditions).toHaveLength(2);
    expect(characteristics.audioRenditions.map((track) => track.isAudioDescription)).toEqual([
      false,
      true,
    ]);
    expect(characteristics.adRenditionIndex).toBe(1);
    expect(characteristics.adEvidence).toBe(AD_EVIDENCE.MANIFEST_CHARACTERISTIC);
  });

  it('does not treat standard track labels as AD', () => {
    expect(isAdAudioLabel('Audiodeskription')).toBe(true);
    expect(isAdAudioLabel('Hörfilm')).toBe(true);
    expect(isAdAudioLabel('TV Ton')).toBe(false);
    expect(isAdAudioLabel('Originalton englisch')).toBe(false);
  });

  it('maps evidence from a rendition', () => {
    expect(evidenceForRendition({ name: 'TV Ton', isAudioDescription: false })).toBe(
      AD_EVIDENCE.NONE,
    );
    expect(evidenceForRendition({ name: 'Audiodeskription', isAudioDescription: true })).toBe(
      AD_EVIDENCE.MANIFEST_LABEL,
    );
    expect(
      evidenceForRendition({
        name: 'Deutsch',
        characteristics: 'public.accessibility.describes-video',
        isAudioDescription: true,
      }),
    ).toBe(AD_EVIDENCE.MANIFEST_CHARACTERISTIC);
  });
});

describe('AD audio selection', () => {
  it('locates AD tracks in hls.js-style tracks', () => {
    expect(findAdTrackIndex([{ name: 'TV Ton' }, { name: 'Audiodeskription' }])).toBe(1);
    expect(findAdTrackIndex([{ name: 'Audiodeskription' }, { name: 'TV Ton' }])).toBe(0);
    expect(findAdTrackIndex([{ name: 'TV Ton' }, { name: 'Originalton' }])).toBe(-1);
    expect(findAdTrackIndex(null)).toBe(-1);
  });

  it('selects the AD track for ZDF and records manifest evidence', () => {
    const player = {
      audioTracks: [
        { name: 'TV Ton', lang: 'de' },
        { name: 'Originalton englisch', lang: 'en' },
        { name: 'Audiodeskription', lang: 'de' },
      ],
      audioTrack: 0,
    };
    const result = applyAdAudioSelection(player, {
      manifestAudioTracks: zdfMain.audioRenditions,
    });
    expect(player.audioTrack).toBe(2);
    expect(result.status).toBe('ad-selected');
    expect(result.adAvailable).toBe(true);
    expect(result.manifestAdAvailable).toBe(true);
    expect(result.selectedIndex).toBe(2);
    expect(result.selectedName).toBe('Audiodeskription');
    expect(result.adEvidence).toBe(AD_EVIDENCE.MANIFEST_LABEL);
  });

  it('uses source evidence for ZDF class=ad and KiKA AD entries', () => {
    const zdfPlayer = {
      audioTracks: [{ name: 'Audiodeskription' }, { name: 'TV Ton' }],
      audioTrack: 1,
    };
    const zdfResult = applyAdAudioSelection(zdfPlayer, {
      manifestAudioTracks: zdfAd.audioRenditions,
      sourceEvidence: AD_EVIDENCE.SOURCE_AD_CLASS,
    });
    expect(zdfPlayer.audioTrack).toBe(0);
    expect(zdfResult.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_CLASS);

    const kikaPlayer = {
      audioTracks: [{ name: 'Audiodeskription' }, { name: 'TV Ton' }],
      audioTrack: 1,
    };
    const kikaResult = applyAdAudioSelection(kikaPlayer, {
      manifestAudioTracks: kikaAd.audioRenditions,
      sourceEvidence: AD_EVIDENCE.SOURCE_AD_ENTRY,
    });
    expect(kikaPlayer.audioTrack).toBe(0);
    expect(kikaResult.selectedName).toBe('Audiodeskription');
    expect(kikaResult.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_ENTRY);
  });

  it('selects the AD track for a neutral label with the accessibility characteristic', () => {
    const player = {
      audioTracks: [{ name: 'Deutsch' }, { name: 'Deutsch' }],
      audioTrack: 0,
    };
    const result = applyAdAudioSelection(player, {
      manifestAudioTracks: characteristics.audioRenditions,
    });
    expect(player.audioTrack).toBe(1);
    expect(result.status).toBe('ad-selected');
    expect(result.adEvidence).toBe(AD_EVIDENCE.MANIFEST_CHARACTERISTIC);
  });

  it('standard fallback never claims AD when the player has no AD track', () => {
    const player = {
      audioTracks: [{ name: 'TV Ton', lang: 'de' }],
      audioTrack: 0,
    };
    const result = applyAdAudioSelection(player, {
      manifestAudioTracks: kikaStandard.audioRenditions,
    });
    expect(player.audioTrack).toBe(0);
    expect(result.status).toBe('standard-fallback');
    expect(result.adAvailable).toBe(false);
    expect(result.manifestAdAvailable).toBe(false);
    expect(result.reason).toBe('no-ad-track-in-manifest');
    expect(result.adEvidence).toBe(AD_EVIDENCE.NONE);
  });

  it('reports when the manifest has AD but the player does not expose it', () => {
    const player = { audioTracks: [{ name: 'TV Ton' }], audioTrack: 0 };
    const result = applyAdAudioSelection(player, {
      manifestAudioTracks: kikaAd.audioRenditions,
    });
    expect(result.status).toBe('standard-fallback');
    expect(result.adAvailable).toBe(false);
    expect(result.manifestAdAvailable).toBe(true);
    expect(result.reason).toBe('ad-track-not-exposed');
    expect(result.adEvidence).toBe(AD_EVIDENCE.NONE);
  });

  it('reports no-audio-tracks for native players without track lists', () => {
    const player = { audioTrack: null };
    const result = applyAdAudioSelection(player, {
      manifestAudioTracks: zdfMain.audioRenditions,
    });
    expect(result.status).toBe('no-audio-tracks');
    expect(result.adAvailable).toBe(false);
    expect(result.manifestAdAvailable).toBe(true);
    expect(player.audioTrack).toBeNull();
    expect(result.adEvidence).toBe(AD_EVIDENCE.NONE);
  });

  it('manual track choice clears AD evidence for standard audio and restores it for AD', () => {
    const tracks = [
      { id: '0', label: 'TV Ton', isAudioDescription: false },
      { id: '1', label: 'Audiodeskription', isAudioDescription: true },
    ];
    const standard = buildAudioSelection({
      tracks,
      selectedIndex: 0,
      manifestAudioTracks: zdfMain.audioRenditions,
      sourceEvidence: AD_EVIDENCE.SOURCE_AD_CLASS,
    });
    expect(standard.status).toBe('standard-fallback');
    expect(standard.adAvailable).toBe(true);
    expect(standard.adEvidence).toBe(AD_EVIDENCE.NONE);

    const ad = buildAudioSelection({
      tracks,
      selectedIndex: 1,
      manifestAudioTracks: zdfMain.audioRenditions,
      sourceEvidence: AD_EVIDENCE.SOURCE_AD_CLASS,
    });
    expect(ad.status).toBe('ad-selected');
    expect(ad.adEvidence).toBe(AD_EVIDENCE.SOURCE_AD_CLASS);
  });
});
