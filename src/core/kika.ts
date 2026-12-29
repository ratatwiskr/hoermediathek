import {
  AD_EVIDENCE,
  classifyAdStatus,
} from './ad-status.js';
import {
  evidenceForRendition,
  isAdAudioLabel,
  parseMasterPlaylist,
} from './hls-playlist.js';
import type {
  AdEvidence,
  AudioRendition,
  AudioTrack,
  KikaAssetInfo,
  KikaResolution,
  MediaItem,
  PlaybackKind,
} from './types.js';

export const KIKA_BASE_URL = 'https://www.kika.de';
export const KIKA_DEFAULT_PLATFORM = 'kikade';
export const KIKA_ACKLEY_AD_CHANNEL_URL =
  'https://www.kika.de/ackley/v1/channels/videos-mit-hoerfassung-102?platform=kikade';

export interface KikaTeaser {
  id?: string;
  urlPath?: string;
  title?: string;
  broadcastSeriesTitle?: string;
  teaserText?: string;
  videoDetails?: {
    description?: string;
    durationInSeconds?: number;
    ageRating?: number | string | null;
    hasAdVideo?: boolean;
    videoType?: string;
  };
}

export interface KikaAssetsResponse {
  webvttUrl?: string | null;
  assets?: Array<{
    url?: string;
    frameWidth?: number | null;
    frameHeight?: number | null;
    profileName?: string | null;
    bitrateVideo?: number | null;
  }>;
}

export function kikaAssetsUrl(videoId: string, platform = KIKA_DEFAULT_PLATFORM): string {
  return `${KIKA_BASE_URL}/_next-api/proxy/v1/videos/${encodeURIComponent(videoId)}/assets?platform=${encodeURIComponent(platform)}`;
}

export function kikaVideoIdFromUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!/(^|\.)kika\.de$/i.test(url.hostname)) return null;

  const lastSegment = url.pathname.split('/').filter(Boolean).at(-1) ?? '';
  const id = lastSegment.replace(/\.html?$/i, '');
  return id || null;
}

export function normalizeKikaVideoId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  const fromUrl = kikaVideoIdFromUrl(value);
  if (fromUrl) return fromUrl;
  if (/^[a-z0-9][a-z0-9-_]+$/i.test(value)) return value;
  return null;
}

function kikaPublicUrl(teaser: KikaTeaser): string {
  const id = teaser.id ?? '';
  const urlPath = String(teaser.urlPath ?? '').replace(/\/+$/, '');
  if (id && urlPath) return `${KIKA_BASE_URL}${urlPath}/${encodeURIComponent(id)}`;
  if (id) return `${KIKA_BASE_URL}/${encodeURIComponent(id)}`;
  return '';
}

/**
 * Only broadcaster metadata counts as AD evidence. Title and URL text are hints.
 */
export function hasKikaAdEntry(teaser: KikaTeaser | null | undefined): boolean {
  const details = teaser?.videoDetails ?? {};
  return details.videoType === 'adContent' || details.hasAdVideo === true;
}

export function classifyKikaTeaser(teaser: KikaTeaser = {}) {
  return classifyAdStatus({ separateEntry: hasKikaAdEntry(teaser) });
}

export function parseKikaTeaser(teaser: KikaTeaser = {}): MediaItem {
  const details = teaser.videoDetails ?? {};
  return {
    id: teaser.id ?? '',
    source: 'kika',
    title: teaser.title ?? '',
    series: teaser.broadcastSeriesTitle || undefined,
    description: details.description || teaser.teaserText || undefined,
    durationSeconds: Number.isFinite(details.durationInSeconds)
      ? details.durationInSeconds
      : undefined,
    ageRating:
      details.ageRating !== undefined && details.ageRating !== null
        ? String(details.ageRating)
        : undefined,
    publicUrl: kikaPublicUrl(teaser),
    adStatus: classifyKikaTeaser(teaser),
    audioTracks: [],
  };
}

function rawKikaTeasers(data: unknown): KikaTeaser[] {
  const payload = data && typeof data === 'object' ? (data as { plusContent?: unknown }) : null;
  const clusters = Array.isArray(payload?.plusContent)
    ? (payload.plusContent as Array<{ teasers?: unknown }>)
    : [];
  return clusters.flatMap((cluster) =>
    Array.isArray(cluster?.teasers) ? (cluster.teasers as KikaTeaser[]) : [],
  );
}

export function findKikaTeaser(data: unknown, id: string): KikaTeaser | null {
  if (!id) return null;
  return rawKikaTeasers(data).find((teaser) => teaser?.id === id) ?? null;
}

export function parseKikaChannel(data: unknown): MediaItem[] {
  return rawKikaTeasers(data).map((teaser) => parseKikaTeaser(teaser));
}

export function parseAudiotrackLabels(hlsUrl: unknown): AudioTrack[] {
  if (typeof hlsUrl !== 'string' || hlsUrl.length === 0) return [];
  let url: URL;
  try {
    url = new URL(hlsUrl);
  } catch {
    return [];
  }
  const raw = url.searchParams.get('audiotrack');
  if (!raw) return [];

  const tracks: AudioTrack[] = [];
  for (const part of raw.split(',')) {
    const match = part.match(/^(\d+):([^:]*):(.*)$/);
    if (!match) continue;
    const label = match[3].trim();
    tracks.push({
      id: `kika-audio-${match[1]}`,
      language: match[2] || undefined,
      label,
      isAudioDescription: isAdAudioLabel(label),
      isDefault: tracks.length === 0,
    });
  }
  return tracks;
}

export function parseKikaAssets(data: unknown): KikaAssetInfo {
  const payload =
    data && typeof data === 'object' ? (data as KikaAssetsResponse) : ({} as KikaAssetsResponse);
  const assets = Array.isArray(payload.assets) ? payload.assets : [];
  const hlsAsset = assets.find(
    (asset) => typeof asset?.url === 'string' && /\.m3u8(\?|$)/i.test(asset.url),
  );
  const progressive = assets
    .filter((asset): asset is typeof asset & { url: string } => typeof asset?.url === 'string' && /\.mp4(\?|$)/i.test(asset.url))
    .map((asset) => ({
      url: asset.url,
      width: asset.frameWidth ?? null,
      height: asset.frameHeight ?? null,
      profileName: asset.profileName ?? null,
      bitrate: asset.bitrateVideo ?? null,
    }))
    .sort(
      (a, b) =>
        (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0) ||
        (b.bitrate ?? 0) - (a.bitrate ?? 0),
    );

  const hlsUrl = hlsAsset?.url ?? null;
  const mp4Url = progressive[0]?.url ?? null;

  return {
    hlsUrl,
    mp4Url,
    mp4Streams: progressive,
    audioTracksHint: parseAudiotrackLabels(hlsUrl),
    subtitleUrl: payload.webvttUrl ?? null,
  };
}

export function resolveKikaPlayback({
  teaser = {},
  assets = null,
  manifestText = null,
}: {
  teaser?: KikaTeaser;
  assets?: unknown;
  manifestText?: string | null;
} = {}): KikaResolution {
  const baseItem = parseKikaTeaser(teaser);
  const assetInfo = parseKikaAssets(assets ?? {});
  const manifest = manifestText ? parseMasterPlaylist(manifestText) : null;
  const manifestAudio: AudioRendition[] = manifest?.audioRenditions ?? [];
  const hasAdManifestTrack = manifestAudio.some((rendition) => rendition.isAudioDescription);
  const isAdEntry = hasKikaAdEntry(teaser);

  const adStatus = classifyAdStatus({
    separateEntry: isAdEntry,
    separateAdTrack: hasAdManifestTrack,
  });

  const audioTracks: AudioTrack[] =
    manifestAudio.length > 0
      ? manifestAudio.map((rendition) => ({
          id: `kika-audio-${rendition.index}`,
          language: rendition.language || undefined,
          label: rendition.name || undefined,
          isAudioDescription: rendition.isAudioDescription,
          isDefault: rendition.default,
        }))
      : assetInfo.audioTracksHint.map((track) => ({
          id: track.id,
          language: track.language,
          label: track.label,
          isAudioDescription: track.isAudioDescription,
          isDefault: track.isDefault,
        }));

  const manifestAdRendition = manifestAudio.find((rendition) => rendition.isAudioDescription);
  const manifestEvidence: AdEvidence = manifestAdRendition
    ? evidenceForRendition(manifestAdRendition)
    : AD_EVIDENCE.NONE;
  const adEvidence: AdEvidence = isAdEntry
    ? AD_EVIDENCE.SOURCE_AD_ENTRY
    : hasAdManifestTrack
      ? manifestEvidence
      : AD_EVIDENCE.NONE;

  const streamUrl = assetInfo.hlsUrl ?? assetInfo.mp4Url;
  const kind: PlaybackKind = assetInfo.hlsUrl ? 'hls' : assetInfo.mp4Url ? 'progressive' : 'none';

  return {
    mediaItem: {
      ...baseItem,
      streamUrl: streamUrl ?? undefined,
      adStatus,
      audioTracks,
    },
    audioTracks,
    playback: {
      kind,
      streamUrl,
      hlsUrl: assetInfo.hlsUrl,
      mp4Url: assetInfo.mp4Url,
      isAdStream: hasAdManifestTrack || isAdEntry,
      adRenditionIndex: manifest?.adRenditionIndex ?? -1,
      audioRenditions: manifestAudio,
      mp4Streams: assetInfo.mp4Streams,
      subtitleUrl: assetInfo.subtitleUrl,
      adStatus,
      adEvidence,
    },
  };
}

export async function fetchKikaChannel({
  fetchImpl = globalThis.fetch,
  url = KIKA_ACKLEY_AD_CHANNEL_URL,
  signal,
}: { fetchImpl?: typeof fetch; url?: string; signal?: AbortSignal } = {}): Promise<MediaItem[] | null> {
  if (typeof fetchImpl !== 'function') return null;
  const init: RequestInit = { headers: { Accept: 'application/json' } };
  if (signal) init.signal = signal;
  const response = await fetchImpl(url, init);
  if (!response?.ok) return null;
  return parseKikaChannel(await response.json());
}

export async function fetchKikaAssets(
  value: string,
  {
    fetchImpl = globalThis.fetch,
    platform = KIKA_DEFAULT_PLATFORM,
    signal,
  }: { fetchImpl?: typeof fetch; platform?: string; signal?: AbortSignal } = {},
): Promise<KikaAssetsResponse | null> {
  const id = normalizeKikaVideoId(value);
  if (!id || typeof fetchImpl !== 'function') return null;
  const init: RequestInit = { headers: { Accept: 'application/json' } };
  if (signal) init.signal = signal;
  const response = await fetchImpl(kikaAssetsUrl(id, platform), init);
  if (!response?.ok) return null;
  return (await response.json()) as KikaAssetsResponse;
}
