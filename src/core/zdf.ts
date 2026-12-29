import {
  AD_EVIDENCE,
  AD_STATUS,
  classifyAdStatus,
  isAudioDescriptionClass,
} from './ad-status.js';
import type {
  AdStatus,
  AudioTrack,
  MediaItem,
  PlaybackKind,
  ZdfResolution,
  ZdfStream,
} from './types.js';

export const ZDF_FUTURA_BASE = 'https://zdf-prod-futura.zdf.de/mediathekV2/document/';

interface ZdfFormat {
  url?: string;
  class?: string;
  quality?: string;
  mimeType?: string;
  type?: string;
  language?: string;
}

interface ZdfDocument {
  id?: string;
  titel?: string;
  title?: string;
  brandTitle?: string;
  beschreibung?: string;
  length?: number | string;
  fsk?: string;
  sharingUrl?: string;
  episodeNumber?: string;
  seasonNumber?: string;
  formitaeten?: ZdfFormat[];
}

const QUALITY_SCORE: Record<string, number> = {
  auto: 100,
  hd: 90,
  veryhigh: 80,
  high: 70,
  med: 60,
  low: 50,
};

function qualityScore(quality: unknown): number {
  return QUALITY_SCORE[String(quality ?? '').toLowerCase()] ?? 10;
}

function isHlsFormat(format: ZdfFormat | null | undefined): boolean {
  if (!format) return false;
  return (
    /mpegurl/i.test(String(format.mimeType ?? '')) ||
    /m3u8/i.test(String(format.type ?? '')) ||
    /\.m3u8(\?|$)/i.test(String(format.url ?? ''))
  );
}

function isMp4Format(format: ZdfFormat | null | undefined): boolean {
  if (!format) return false;
  return (
    /video\/mp4/i.test(String(format.mimeType ?? '')) ||
    /\.mp4(\?|$)/i.test(String(format.url ?? ''))
  );
}

function preferredFormat(formats: ZdfFormat[]): ZdfFormat | null {
  return [...formats].sort((a, b) => qualityScore(b.quality) - qualityScore(a.quality))[0] ?? null;
}

function zdfClassLabel(audioClass: string): string {
  const normalized = audioClass.toLowerCase();
  if (normalized === 'ad') return 'Audiodeskription';
  if (normalized === 'main') return 'TV-Ton';
  if (normalized === 'ot') return 'Originalton';
  return audioClass;
}

export function zdfDocumentIdFromUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!/(^|\.)zdf\.de$/i.test(url.hostname)) return null;

  const lastSegment = url.pathname.split('/').filter(Boolean).at(-1) ?? '';
  const id = lastSegment.replace(/\.html?$/i, '');
  return id || null;
}

export function normalizeZdfDocumentId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  const fromUrl = zdfDocumentIdFromUrl(value);
  if (fromUrl) return fromUrl;
  if (/^[a-z0-9][a-z0-9-_]+$/i.test(value)) return value;
  return null;
}

function toMediaItem(
  doc: ZdfDocument,
  formitaeten: ZdfFormat[],
  audioTracks: AudioTrack[],
  preferred: ZdfFormat | null,
): MediaItem {
  const episode =
    doc.episodeNumber && doc.seasonNumber
      ? `S${doc.seasonNumber}/E${doc.episodeNumber}`
      : doc.episodeNumber || undefined;

  const adStatus: AdStatus = classifyAdStatus({
    separateAdTrack: formitaeten.some((format) => isAudioDescriptionClass(format.class)),
  });

  return {
    id: doc.id ?? zdfDocumentIdFromUrl(doc.sharingUrl) ?? '',
    source: 'zdf',
    title: doc.titel ?? doc.title ?? '',
    series: doc.brandTitle || undefined,
    episode,
    description: doc.beschreibung || undefined,
    durationSeconds: Number.isFinite(Number(doc.length)) ? Number(doc.length) : undefined,
    ageRating:
      doc.fsk && doc.fsk !== 'none' && doc.fsk !== 'ab 0' ? String(doc.fsk) : undefined,
    publicUrl: doc.sharingUrl ?? (doc.id ? `https://www.zdf.de/video/${doc.id}` : ''),
    streamUrl: preferred?.url ?? undefined,
    adStatus,
    audioTracks,
  };
}

/**
 * Parse a ZDF Futura document. The Futura endpoint has CORS `*` and needs no token.
 */
export function parseZdfDocument(documentOrResponse: unknown): ZdfResolution | null {
  const source =
    documentOrResponse && typeof documentOrResponse === 'object'
      ? (documentOrResponse as { document?: unknown })
      : null;
  const doc =
    source && source.document && typeof source.document === 'object'
      ? (source.document as ZdfDocument)
      : source && 'document' in (source as object)
        ? null
        : (documentOrResponse as ZdfDocument | null);
  if (!doc || typeof doc !== 'object') return null;

  const formitaeten = Array.isArray(doc.formitaeten)
    ? doc.formitaeten.filter((format): format is ZdfFormat => !!format && typeof format === 'object')
    : [];
  const hlsFormats = formitaeten.filter(isHlsFormat);
  const mp4Formats = formitaeten.filter(isMp4Format);

  const adHls = preferredFormat(
    hlsFormats.filter((format) => isAudioDescriptionClass(format.class)),
  );
  const mainHls = preferredFormat(
    hlsFormats.filter((format) => String(format.class ?? '').toLowerCase() === 'main'),
  );
  const otherHls = preferredFormat(hlsFormats);
  const adMp4 = preferredFormat(
    mp4Formats.filter((format) => isAudioDescriptionClass(format.class)),
  );
  const mainMp4 = preferredFormat(
    mp4Formats.filter((format) => String(format.class ?? '').toLowerCase() === 'main'),
  );
  const otherMp4 = preferredFormat(mp4Formats);
  const preferred = adHls ?? mainHls ?? otherHls ?? adMp4 ?? mainMp4 ?? otherMp4 ?? null;

  const classes: string[] = [];
  for (const format of formitaeten) {
    const key = String(format.class ?? '').trim().toLowerCase();
    if (key && !classes.includes(key)) classes.push(key);
  }

  const audioTracks: AudioTrack[] = classes.map((audioClass) => {
    const example = formitaeten.find(
      (format) => String(format.class ?? '').trim().toLowerCase() === audioClass,
    );
    return {
      id: `zdf-audio-${audioClass}`,
      language: example?.language || undefined,
      label: zdfClassLabel(audioClass),
      isAudioDescription: isAudioDescriptionClass(audioClass),
      isDefault: audioClass === 'main',
    };
  });

  const streams: ZdfStream[] = formitaeten.map((format) => ({
    url: format.url ?? '',
    class: format.class || null,
    quality: format.quality || null,
    mimeType: format.mimeType || null,
    type: format.type || null,
    language: format.language || null,
    isHls: isHlsFormat(format),
    isAudioDescription: isAudioDescriptionClass(format.class),
  }));

  const preferredIsHls = preferred ? isHlsFormat(preferred) : false;
  const kind: PlaybackKind = preferred ? (preferredIsHls ? 'hls' : 'progressive') : 'none';
  const adStatus: AdStatus = classifyAdStatus({ separateAdTrack: classes.includes('ad') });
  const isAdStream = isAudioDescriptionClass(preferred?.class);
  const adEvidence = adStatus !== AD_STATUS.UNVERIFIED ? AD_EVIDENCE.SOURCE_AD_CLASS : AD_EVIDENCE.NONE;

  return {
    mediaItem: toMediaItem(doc, formitaeten, audioTracks, preferred),
    audioTracks,
    playback: {
      kind,
      streamUrl: preferred?.url ?? null,
      streamClass: preferred?.class ?? null,
      quality: preferred?.quality ?? null,
      isAdStream,
      streams,
      adStatus,
      adEvidence,
    },
  };
}

export async function fetchZdfDocument(
  value: string,
  {
    fetchImpl = globalThis.fetch,
    baseUrl = ZDF_FUTURA_BASE,
    signal,
  }: { fetchImpl?: typeof fetch; baseUrl?: string; signal?: AbortSignal } = {},
): Promise<ZdfDocument | null> {
  const id = normalizeZdfDocumentId(value);
  if (!id || typeof fetchImpl !== 'function') return null;

  const init: RequestInit = { headers: { Accept: 'application/json' } };
  if (signal) init.signal = signal;
  const response = await fetchImpl(`${baseUrl}${encodeURIComponent(id)}`, init);
  if (!response?.ok) return null;

  const data = (await response.json()) as { document?: ZdfDocument } | null;
  return data?.document ?? null;
}
