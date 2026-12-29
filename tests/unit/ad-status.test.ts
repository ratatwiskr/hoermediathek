import { describe, expect, it } from 'vitest';
import {
  AD_EVIDENCE,
  AD_STATUS,
  AD_STATUS_TEXT,
  AD_EVIDENCE_TEXT,
  classifyAdStatus,
  classifyZdfFormats,
  hasAdTextMarker,
  hasAdUrlMarker,
  isAudioDescriptionClass,
} from '../../src/core/ad-status.js';
import { classifyKikaTeaser } from '../../src/core/kika.js';
import { hasMvwAdHint, parseMvwItem } from '../../src/core/mediathekview.js';

describe('AD status classification', () => {
  it('follows the architecture precedence', () => {
    expect(
      classifyAdStatus({
        separateEntry: true,
        separateAdTrack: true,
        mixedAdTrack: true,
        explicitNonAd: true,
      }),
    ).toBe(AD_STATUS.SEPARATE_HOERFILM);
    expect(
      classifyAdStatus({ separateAdTrack: true, mixedAdTrack: true, explicitNonAd: true }),
    ).toBe(AD_STATUS.SEPARATE_AD_TRACK);
    expect(classifyAdStatus({ mixedAdTrack: true, explicitNonAd: true })).toBe(
      AD_STATUS.MIXED_AD_TRACK,
    );
    expect(classifyAdStatus({ explicitNonAd: true })).toBe(AD_STATUS.NOT_AD);
    expect(classifyAdStatus({})).toBe(AD_STATUS.UNVERIFIED);
  });

  it('has text labels that do not say verified or listening-tested', () => {
    for (const status of Object.values(AD_STATUS)) {
      expect(AD_STATUS_TEXT[status]).not.toMatch(/verified|listening-tested/i);
    }
    for (const evidence of Object.values(AD_EVIDENCE)) {
      expect(AD_EVIDENCE_TEXT[evidence]).not.toMatch(/verified|listening-tested/i);
    }
  });
});

describe('AD hint markers', () => {
  it('match known labels and not ordinary words', () => {
    for (const title of [
      'Patient (Hörfassung)',
      'Hörfassung: Die goldene Gans',
      'Peterchens Mondfahrt (AD)',
      'James Bond 007 (Audiodeskription)',
      'Der Hörfilm',
      'Audio description version',
    ]) {
      expect(hasAdTextMarker(title), title).toBe(true);
    }

    for (const title of [
      'Bad Company',
      'Stadt der Träume',
      'Einladung zum Essen',
      'TV Ton',
      'Originalton englisch',
      'Die Last der Lügen',
      'DSV-Adler historisch schlecht',
    ]) {
      expect(hasAdTextMarker(title), title).toBe(false);
    }
  });

  it('match specific AD URL markers', () => {
    expect(hasAdUrlMarker('https://cdn.example/audio_description.xl.mp4')).toBe(true);
    expect(hasAdUrlMarker('https://cdn.example/_ad_rhf/file.mp4')).toBe(true);
    expect(hasAdUrlMarker('https://www.kika.de/sendung/videos/audiodeskription/folge-102')).toBe(true);
    expect(hasAdUrlMarker('https://www.zdf.de/video/serien/show/folge-100')).toBe(false);
  });
});

describe('source metadata rules', () => {
  it('marks a ZDF separate AD audio track only when class=ad exists', () => {
    expect(classifyZdfFormats([{ class: 'main' }, { class: 'ot' }, { class: 'ad' }])).toBe(
      AD_STATUS.SEPARATE_AD_TRACK,
    );
    expect(classifyZdfFormats([{ class: 'main' }, { class: 'ot' }])).toBe(AD_STATUS.UNVERIFIED);
    expect(classifyZdfFormats([])).toBe(AD_STATUS.UNVERIFIED);
    expect(isAudioDescriptionClass('ad')).toBe(true);
    expect(isAudioDescriptionClass('AD')).toBe(true);
    expect(isAudioDescriptionClass('main')).toBe(false);
  });

  it('marks KiKA AD entries from videoDetails and never from the title alone', () => {
    expect(
      classifyKikaTeaser({
        title: 'Peterchens Mondfahrt (AD)',
        videoDetails: { videoType: 'adContent', hasAdVideo: true },
      }),
    ).toBe(AD_STATUS.SEPARATE_HOERFILM);
    expect(
      classifyKikaTeaser({
        title: 'Some standard episode',
        videoDetails: { videoType: 'content', hasAdVideo: false },
      }),
    ).toBe(AD_STATUS.UNVERIFIED);
    expect(
      classifyKikaTeaser({
        title: 'Peterchens Mondfahrt (AD)',
        urlPath: '/filme/videos/audiodeskription',
        videoDetails: { videoType: 'content', hasAdVideo: false },
      }),
    ).toBe(AD_STATUS.UNVERIFIED);
  });

  it('keeps MediathekViewWeb items unverified and exposes title hints separately', () => {
    const adItem = parseMvwItem({
      channel: 'ZDF',
      topic: 'Märchenperlen',
      title: 'Hörfassung: Die goldene Gans',
      url_website: 'https://www.zdf.de/kinder/maerchenperlen/hoerfassung-die-goldene-gans-102.html',
      url_video: 'https://cdn.example/161204_die_goldene_gans_ad_rhf.mp4',
    });
    expect(adItem.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(hasMvwAdHint(adItem)).toBe(true);

    const standardItem = parseMvwItem({
      channel: 'ZDF',
      topic: 'Sport',
      title: 'DSV-Adler historisch schlecht',
      url_website: 'https://www.zdfheute.de/sport/skispringen-100.html',
      url_video: 'https://cdn.example/261229_tournee_auftakt.mp4',
    });
    expect(standardItem.adStatus).toBe(AD_STATUS.UNVERIFIED);
    expect(hasMvwAdHint(standardItem)).toBe(false);
  });
});
