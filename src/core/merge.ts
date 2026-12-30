import { hasAdTextMarker, hasAdUrlMarker } from './ad-status.js';
import type { MediaItem, PlaybackPlan } from './types.js';

export interface MergedMediaRow {
  key: string;
  primary: MediaItem;
  variants: MediaItem[];
}

const AD_MARKER_WORD = 'hörfassung|hoerfassung|audiodeskription|hörfilm|hoerfilm';
const AD_PREFIX = new RegExp(`^\\s*(?:${AD_MARKER_WORD})\\s*:\\s*`, 'i');
const AD_PARENTHESISED = new RegExp(`\\s*\\((?:${AD_MARKER_WORD})\\)`, 'gi');
const MAX_DURATION_DIFFERENCE_SECONDS = 60;

/**
 * Lower-cased title with explicit AD title markers removed, for duplicate grouping.
 */
export function normalizeTitleForMerge(title: unknown): string {
  let value = String(title ?? '').trim();
  let previous = '';
  while (value !== previous) {
    previous = value;
    value = value.replace(AD_PREFIX, '');
  }
  value = value.replace(AD_PARENTHESISED, ' ');
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function mergeKey(item: Pick<MediaItem, 'series' | 'title'>): string | null {
  const title = normalizeTitleForMerge(item.title);
  if (!title) return null;
  const series = String(item.series ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return `${series}||${title}`;
}

function normalizeEpisodeValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase().replace(/\s+/g, '');
  return trimmed || null;
}

/**
 * Episode number from metadata or from common broadcast title patterns:
 * "(S03/E07)", leading "17. ", or "Folge 17".
 */
export function extractEpisode(item: Pick<MediaItem, 'episode' | 'title'>): string | null {
  const explicit = normalizeEpisodeValue(item.episode);
  if (explicit) return explicit;
  const title = String(item.title ?? '');
  const seasonEpisode = title.match(/\bS(\d{1,3})\s*\/\s*E(\d{1,4})\b/i);
  if (seasonEpisode) return `s${Number(seasonEpisode[1])}/e${Number(seasonEpisode[2])}`;
  const leading = title.match(/^\s*(\d{1,4})\.\s+/);
  if (leading) return `e${Number(leading[1])}`;
  const episodeWord = title.match(/\b(?:Folge|Episode)\s*(\d{1,4})\b/i);
  if (episodeWord) return `e${Number(episodeWord[1])}`;
  return null;
}

function durationCompatible(a: MediaItem, b: MediaItem): boolean {
  const first = a.durationSeconds;
  const second = b.durationSeconds;
  if (!Number.isFinite(first) || !Number.isFinite(second)) return false;
  return Math.abs((first as number) - (second as number)) <= MAX_DURATION_DIFFERENCE_SECONDS;
}

function episodesCompatible(a: MediaItem, b: MediaItem): boolean {
  const first = extractEpisode(a);
  const second = extractEpisode(b);
  if (first === null && second === null) return true;
  if (first === null || second === null) return false;
  return first === second;
}

/**
 * Merge only when the key matches, lengths are within 60 seconds and episodes agree.
 * Missing length or episode information stays separate ("if unsure, do not merge").
 */
export function canMergeItems(a: MediaItem, b: MediaItem): boolean {
  const keyA = mergeKey(a);
  const keyB = mergeKey(b);
  if (!keyA || !keyB || keyA !== keyB) return false;
  return durationCompatible(a, b) && episodesCompatible(a, b);
}

function sameVariant(a: MediaItem, b: MediaItem): boolean {
  if (a.id && b.id && a.id === b.id && a.source === b.source) return true;
  if (!a.publicUrl || !b.publicUrl) return false;
  return (
    a.source === b.source &&
    a.publicUrl === b.publicUrl &&
    a.title === b.title &&
    a.durationSeconds === b.durationSeconds &&
    a.streamUrl === b.streamUrl
  );
}

/**
 * Group duplicate items across all loaded pages. Earlier rows keep their place.
 */
export function mergeMediaItems(items: MediaItem[]): MergedMediaRow[] {
  const rows: MergedMediaRow[] = [];
  for (const item of items) {
    const key = mergeKey(item);
    if (key) {
      const existing = rows.find(
        (row) => row.key === key && row.variants.every((variant) => canMergeItems(variant, item)),
      );
      if (existing) {
        if (!existing.variants.some((variant) => sameVariant(variant, item))) {
          existing.variants.push(item);
        }
        continue;
      }
    }
    rows.push({ key: key ?? `unique:${rows.length}`, primary: item, variants: [item] });
  }
  return rows;
}

export function variantHasAdHint(item: MediaItem): boolean {
  return [item.title, item.description, item.publicUrl, item.streamUrl].some(
    (value) => hasAdTextMarker(value) || hasAdUrlMarker(value),
  );
}

/**
 * Variants with an AD hint first, then the others; newest first in each group.
 */
export function orderVariants(variants: MediaItem[]): MediaItem[] {
  const timestampOf = (item: MediaItem): number =>
    typeof item.publishedAt === 'number' && Number.isFinite(item.publishedAt)
      ? item.publishedAt
      : Number.NEGATIVE_INFINITY;
  return variants
    .map((item, index) => ({
      item,
      index,
      hint: variantHasAdHint(item),
      time: timestampOf(item),
    }))
    .sort((a, b) => {
      if (a.hint !== b.hint) return a.hint ? -1 : 1;
      if (a.time !== b.time) return b.time - a.time;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

/**
 * A plan proves an AD track only with positive evidence and a usable AD stream/track.
 */
export function planProvesAd(
  plan: Pick<PlaybackPlan, 'kind' | 'adEvidence' | 'manifestAudioRenditions'>,
): boolean {
  if (plan.adEvidence === 'none') return false;
  if (plan.kind === 'hls') {
    return plan.manifestAudioRenditions.some((rendition) => rendition.isAudioDescription);
  }
  return plan.kind === 'progressive';
}

export type AudioTypeLabel =
  | 'Audiodeskription'
  | 'Normalton'
  | 'Audiodeskription nicht bestätigt';

export function audioLabelFor({
  provenAd,
  adTitleHint,
}: {
  provenAd: boolean;
  adTitleHint: boolean;
}): AudioTypeLabel {
  if (provenAd) return 'Audiodeskription';
  if (adTitleHint) return 'Audiodeskription nicht bestätigt';
  return 'Normalton';
}
