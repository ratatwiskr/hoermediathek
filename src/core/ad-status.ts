import type { AdEvidence, AdStatus } from './types.js';

export const AD_STATUS = Object.freeze({
  SEPARATE_HOERFILM: 'separate-hoerfilm',
  SEPARATE_AD_TRACK: 'separate-ad-track',
  MIXED_AD_TRACK: 'mixed-ad-track',
  UNVERIFIED: 'unverified',
  NOT_AD: 'not-ad',
} satisfies Record<string, AdStatus>);

export const AD_STATUS_VALUES: readonly AdStatus[] = Object.freeze([
  AD_STATUS.SEPARATE_HOERFILM,
  AD_STATUS.SEPARATE_AD_TRACK,
  AD_STATUS.MIXED_AD_TRACK,
  AD_STATUS.UNVERIFIED,
  AD_STATUS.NOT_AD,
]);

export const AD_EVIDENCE = Object.freeze({
  SOURCE_AD_ENTRY: 'source-ad-entry',
  SOURCE_AD_CLASS: 'source-ad-class',
  MANIFEST_CHARACTERISTIC: 'manifest-characteristic',
  MANIFEST_LABEL: 'manifest-label',
  USER_LISTENING_TEST: 'user-listening-test',
  NONE: 'none',
} satisfies Record<string, AdEvidence>);

export const AD_EVIDENCE_TEXT: Readonly<Record<AdEvidence, string>> = Object.freeze({
  'source-ad-entry': 'broadcaster AD entry',
  'source-ad-class': 'ZDF stream class "ad"',
  'manifest-characteristic': 'HLS manifest accessibility characteristic',
  'manifest-label': 'HLS manifest audio label',
  'user-listening-test': 'your listening confirmation',
  none: 'no AD evidence',
});

export const AD_STATUS_TEXT: Readonly<Record<AdStatus, string>> = Object.freeze({
  'separate-hoerfilm': 'AD entry (broadcaster metadata)',
  'separate-ad-track': 'AD track (broadcaster metadata)',
  'mixed-ad-track': 'AD mixed in audio (broadcaster metadata)',
  unverified: 'AD not checked',
  'not-ad': 'No AD (explicit control)',
});

const AD_TEXT_PATTERNS = [
  /hörfassung/i,
  /hoerfassung/i,
  /audiodeskription/i,
  /hörfilm/i,
  /hoerfilm/i,
  /audio[-\s]?description/i,
  /(?:^|[\s([|\-–—:])AD(?:$|[\s)\]\-–—:])/,
];

const AD_URL_MARKERS = [
  'audio_description',
  '_ad_rhf',
  'audiodeskription',
  'hoerfassung',
  'hörfassung',
  'hoerfilm',
  'hörfilm',
  'describes-video',
];

/**
 * Title text is a hint for the UI only. It is never AD evidence (Spec 004).
 */
export function hasAdTextMarker(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  return AD_TEXT_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * URL text is a hint for research only. It is never AD evidence (Spec 004).
 */
export function hasAdUrlMarker(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  const lower = value.toLowerCase();
  return AD_URL_MARKERS.some((marker) => lower.includes(marker));
}

export function isAudioDescriptionClass(audioClass: unknown): boolean {
  return typeof audioClass === 'string' && audioClass.trim().toLowerCase() === 'ad';
}

/**
 * Classify AD availability using the precedence from docs/architecture.md:
 * separate Hörfilm > separate AD audio track > mixed AD track > not AD > unverified.
 * Callers must pass only source evidence, never title text or language alone.
 */
export function classifyAdStatus({
  separateEntry = false,
  separateAdTrack = false,
  mixedAdTrack = false,
  explicitNonAd = false,
}: {
  separateEntry?: boolean;
  separateAdTrack?: boolean;
  mixedAdTrack?: boolean;
  explicitNonAd?: boolean;
} = {}): AdStatus {
  if (separateEntry) return AD_STATUS.SEPARATE_HOERFILM;
  if (separateAdTrack) return AD_STATUS.SEPARATE_AD_TRACK;
  if (mixedAdTrack) return AD_STATUS.MIXED_AD_TRACK;
  if (explicitNonAd) return AD_STATUS.NOT_AD;
  return AD_STATUS.UNVERIFIED;
}

export function classifyZdfFormats(
  formitaeten: Array<{ class?: string }> | null | undefined = [],
): AdStatus {
  const classes = new Set<string>();
  for (const format of Array.isArray(formitaeten) ? formitaeten : []) {
    if (format && typeof format.class === 'string') {
      classes.add(format.class.trim().toLowerCase());
    }
  }
  return classifyAdStatus({ separateAdTrack: classes.has('ad') });
}
