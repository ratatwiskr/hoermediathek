import {
  AD_EVIDENCE,
  AD_STATUS,
  classifyAdStatus,
} from '../core/ad-status.js';
import { parseMasterPlaylist } from '../core/hls-playlist.js';
import {
  findKikaTeaser,
  KIKA_ACKLEY_AD_CHANNEL_URL,
  kikaAssetsUrl,
  normalizeKikaVideoId,
  parseKikaAssets,
  resolveKikaPlayback,
  type KikaAssetsResponse,
  type KikaTeaser,
} from '../core/kika.js';
import {
  buildMvwQuery,
  MVW_QUERY_URL,
  parseMvwResponse,
  resolveMvwPlaybackPlan,
} from '../core/mediathekview.js';
import {
  normalizeZdfDocumentId,
  parseZdfDocument,
  ZDF_FUTURA_BASE,
} from '../core/zdf.js';
import { kikaVideoIdFromUrl } from '../core/kika.js';
import { zdfDocumentIdFromUrl } from '../core/zdf.js';
import type {
  AdEvidence,
  AudioRendition,
  AudioTrack,
  MediaItem,
  MediaSourceId,
  PlaybackPlan,
} from '../core/types.js';
import { AppError } from './errors.js';

export const DEFAULT_AD_SEARCH_TERMS = ['Hörfassung', 'Audiodeskription', 'Hörfilm'] as const;
export const MVW_PAGE_SIZE = 30;
const DEFAULT_TIMEOUT_MS = 10_000;

export interface AdapterDeps {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

interface FallbackOptions {
  fallbackItem?: MediaItem | null;
  fallbackUrl?: string | null;
  deps?: AdapterDeps;
  fromManifest?: boolean;
}

function isHlsUrl(url: unknown): url is string {
  return typeof url === 'string' && /\.m3u8(\?|#|$)/i.test(url);
}

function shortHash(value: string): string {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
}

function httpError(status: number): AppError {
  if (status === 404) {
    return new AppError('HTTP', 'The service answered with HTTP 404 (not found).', status);
  }
  return new AppError('HTTP', `The service answered with HTTP ${status}.`, status);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  deps: AdapterDeps,
): Promise<Response> {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new AppError('NETWORK', 'No network client is available.');
  }

  const controller = new AbortController();
  const external = deps.signal;
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener('abort', onExternalAbort, { once: true });
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new AppError('TIMEOUT', 'The request timed out. Check your connection and try again.'));
    }, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  });

  try {
    return await Promise.race([
      fetchImpl(url, { ...init, signal: controller.signal }),
      timeoutPromise,
    ]);
  } catch (error) {
    if (timedOut) {
      throw new AppError('TIMEOUT', 'The request timed out. Check your connection and try again.');
    }
    if (external?.aborted) {
      throw new AppError('ABORT', 'The request was cancelled.');
    }
    if (error instanceof AppError) throw error;
    if ((error as { name?: string } | null)?.name === 'AbortError') {
      throw new AppError('TIMEOUT', 'The request timed out. Check your connection and try again.');
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new AppError('NETWORK', 'You are offline.');
    }
    throw new AppError(
      'NETWORK',
      'Network or CORS error. The browser cannot tell which. Check your connection and try again.',
    );
  } finally {
    if (timer) clearTimeout(timer);
    external?.removeEventListener('abort', onExternalAbort);
  }
}

async function requestJson<T = unknown>(
  url: string,
  init: RequestInit,
  deps: AdapterDeps,
): Promise<T> {
  const response = await fetchWithTimeout(url, init, deps);
  if (!response.ok) throw httpError(response.status);
  try {
    return (await response.json()) as T;
  } catch {
    throw new AppError('FORMAT', 'The service answered with an unexpected format.');
  }
}

async function requestText(url: string, init: RequestInit, deps: AdapterDeps): Promise<string> {
  const response = await fetchWithTimeout(url, init, deps);
  if (!response.ok) throw httpError(response.status);
  try {
    return await response.text();
  } catch {
    throw new AppError('FORMAT', 'The service answered with an unexpected format.');
  }
}

function toManifestError(error: unknown): AppError {
  if (error instanceof AppError) {
    if (error.code === 'ABORT') return error;
    if (error.code === 'TIMEOUT') {
      return new AppError('TIMEOUT', 'The stream manifest request timed out. Try again.');
    }
    if (error.code === 'HTTP') {
      const suffix = error.status === 404 ? ' (HTTP 404, not found)' : ` (HTTP ${error.status})`;
      return new AppError(
        'MANIFEST',
        `The stream manifest could not be loaded${suffix}. It may be blocked by CORS, network, or region.`,
        error.status,
      );
    }
    if (error.code === 'FORMAT') {
      return new AppError('FORMAT', 'The link did not return an HLS playlist.');
    }
    if (error.code === 'NETWORK') {
      return new AppError(
        'NETWORK',
        'The stream manifest could not be loaded. The browser reported a network or CORS error.',
      );
    }
  }
  return new AppError('MANIFEST', 'The stream manifest could not be loaded.');
}

async function fetchManifest(streamUrl: string, deps: AdapterDeps): Promise<string> {
  try {
    const text = await requestText(
      streamUrl,
      { headers: { Accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, */*' } },
      deps,
    );
    if (!/^\s*#EXTM3U/.test(text)) {
      throw new AppError('FORMAT', 'The link did not return an HLS playlist.');
    }
    return text;
  } catch (error) {
    throw toManifestError(error);
  }
}

function channelCount(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return undefined;
  const parsed = parseInt(raw.split('/')[0] ?? '', 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function audioTracksFromRenditions(renditions: AudioRendition[]): AudioTrack[] {
  return renditions.map((rendition, index) => ({
    id: String(index),
    language: rendition.language || undefined,
    label: rendition.name || undefined,
    isAudioDescription: rendition.isAudioDescription,
    isDefault: rendition.default,
    channels: channelCount(rendition.channels),
  }));
}

function buildHlsPlan({
  item,
  streamUrl,
  manifestText,
  sourceEvidence = AD_EVIDENCE.NONE,
  audioTracksHint = [],
  note,
  fallbackUsed = false,
}: {
  item: MediaItem;
  streamUrl: string;
  manifestText: string;
  sourceEvidence?: AdEvidence;
  audioTracksHint?: AudioTrack[];
  note?: string;
  fallbackUsed?: boolean;
}): PlaybackPlan {
  const manifest = parseMasterPlaylist(manifestText);
  const hasAdManifest = manifest.audioRenditions.some((rendition) => rendition.isAudioDescription);
  const manifestEvidence = hasAdManifest ? manifest.adEvidence : AD_EVIDENCE.NONE;
  const adEvidence =
    sourceEvidence !== AD_EVIDENCE.NONE ? sourceEvidence : manifestEvidence;
  const separateEntry = item.adStatus === AD_STATUS.SEPARATE_HOERFILM;
  const adStatus = classifyAdStatus({
    separateEntry,
    separateAdTrack: hasAdManifest || item.adStatus === AD_STATUS.SEPARATE_AD_TRACK,
  });
  const audioTracks =
    manifest.audioRenditions.length > 0
      ? audioTracksFromRenditions(manifest.audioRenditions)
      : audioTracksHint;

  return {
    mediaItem: { ...item, streamUrl, adStatus, audioTracks },
    kind: 'hls',
    streamUrl,
    adStatus,
    adEvidence,
    audioTracks,
    manifestAudioRenditions: manifest.audioRenditions,
    ...(note ? { note } : {}),
    ...(fallbackUsed ? { fallbackUsed: true } : {}),
  };
}

async function fallbackPlan(
  item: MediaItem,
  fallbackUrl: string,
  note: string,
  deps: AdapterDeps,
): Promise<PlaybackPlan> {
  const baseItem: MediaItem = { ...item, adStatus: AD_STATUS.UNVERIFIED, audioTracks: [] };
  if (isHlsUrl(fallbackUrl)) {
    const manifestText = await fetchManifest(fallbackUrl, deps);
    return buildHlsPlan({
      item: baseItem,
      streamUrl: fallbackUrl,
      manifestText,
      sourceEvidence: AD_EVIDENCE.NONE,
      note,
      fallbackUsed: true,
    });
  }

  const mediaItem: MediaItem = { ...baseItem, streamUrl: fallbackUrl };
  return {
    mediaItem,
    kind: 'progressive',
    streamUrl: fallbackUrl,
    adStatus: AD_STATUS.UNVERIFIED,
    adEvidence: AD_EVIDENCE.NONE,
    audioTracks: [],
    manifestAudioRenditions: [],
    note,
    fallbackUsed: true,
  };
}

async function handleSourceFailure(
  label: string,
  error: unknown,
  { fallbackItem, fallbackUrl, deps = {}, fromManifest = false }: FallbackOptions,
): Promise<PlaybackPlan> {
  if (error instanceof AppError && error.code === 'ABORT') throw error;
  const normalized = fromManifest ? toManifestError(error) : error;

  if (fallbackItem && fallbackUrl) {
    const reason =
      normalized instanceof AppError ? normalized.message : 'The request failed.';
    return fallbackPlan(
      fallbackItem,
      fallbackUrl,
      `${label}: ${reason} Using the MediathekViewWeb fallback stream.`,
      deps,
    );
  }

  if (normalized instanceof AppError) {
    if (normalized.code === 'HTTP' && normalized.status === 404) {
      throw new AppError(
        'UNAVAILABLE',
        `This ${label} item was not found (HTTP 404) and has no fallback stream.`,
        404,
      );
    }
    if (normalized.code === 'HTTP') {
      throw new AppError(
        'HTTP',
        `The ${label} service answered with HTTP ${normalized.status}.`,
        normalized.status,
      );
    }
    throw normalized;
  }
  throw new AppError('UNAVAILABLE', `The ${label} request failed.`);
}

export interface SearchPageResult {
  items: MediaItem[];
  hasMore: boolean;
  rawCount: number;
}

export async function searchMediathekPage(
  term: string,
  {
    offset = 0,
    size = MVW_PAGE_SIZE,
    sources = ['zdf', 'kika'],
    deps = {},
  }: {
    offset?: number;
    size?: number;
    sources?: Array<'zdf' | 'kika'>;
    deps?: AdapterDeps;
  } = {},
): Promise<SearchPageResult> {
  const channels = sources.map((source) => (source === 'zdf' ? 'ZDF' : 'KiKA'));
  if (channels.length === 0) {
    throw new AppError('UNSUPPORTED', 'Select at least one source.');
  }

  const safeOffset = Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;
  const safeSize = Number.isFinite(size) && size > 0 ? Math.floor(size) : MVW_PAGE_SIZE;
  const trimmed = term.trim();
  const terms = trimmed ? [trimmed] : [...DEFAULT_AD_SEARCH_TERMS];
  const json = await requestJson<unknown>(
    MVW_QUERY_URL,
    {
      method: 'POST',
      // The MVW OPTIONS response has no CORS headers. text/plain avoids a preflight.
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(buildMvwQuery({ terms, channels, size: safeSize, offset: safeOffset })),
    },
    deps,
  );

  const results = (json as { result?: { results?: unknown } } | null)?.result?.results;
  if (!Array.isArray(results)) {
    throw new AppError('FORMAT', 'MediathekViewWeb answered with an unexpected format.');
  }
  const wanted: MediaSourceId[] = sources;
  const items = parseMvwResponse(json).filter((item) => wanted.includes(item.source));
  return {
    items,
    // More pages are available only when the server returned a full page.
    // Count the raw page before client-side source filtering.
    hasMore: results.length === safeSize,
    rawCount: results.length,
  };
}

export async function searchMediathekView(
  term: string,
  options: {
    offset?: number;
    size?: number;
    sources?: Array<'zdf' | 'kika'>;
    deps?: AdapterDeps;
  } = {},
): Promise<MediaItem[]> {
  const page = await searchMediathekPage(term, options);
  return page.items;
}

export async function resolveZdf(
  value: string,
  {
    fallbackItem = null,
    fallbackUrl = null,
    deps = {},
  }: { fallbackItem?: MediaItem | null; fallbackUrl?: string | null; deps?: AdapterDeps } = {},
): Promise<PlaybackPlan> {
  const id = normalizeZdfDocumentId(value);
  if (!id) throw new AppError('UNSUPPORTED', 'This is not a ZDF page link or document ID.');

  let json: unknown;
  try {
    json = await requestJson<unknown>(
      `${ZDF_FUTURA_BASE}${encodeURIComponent(id)}`,
      { headers: { Accept: 'application/json' } },
      deps,
    );
  } catch (error) {
    return handleSourceFailure('ZDF', error, { fallbackItem, fallbackUrl, deps });
  }

  const parsed = parseZdfDocument(json);
  if (!parsed) {
    if (fallbackItem && fallbackUrl) {
      return fallbackPlan(
        fallbackItem,
        fallbackUrl,
        'ZDF: The API answered with unexpected data. Using the MediathekViewWeb fallback stream.',
        deps,
      );
    }
    throw new AppError('FORMAT', 'The ZDF API answered with an unexpected format.');
  }

  const { mediaItem, playback, audioTracks } = parsed;
  if (!playback.streamUrl || playback.kind === 'none') {
    if (fallbackItem && fallbackUrl) {
      return fallbackPlan(
        fallbackItem,
        fallbackUrl,
        'ZDF: This item has no playable stream. Using the MediathekViewWeb fallback stream.',
        deps,
      );
    }
    throw new AppError('UNAVAILABLE', 'This ZDF item has no playable stream.');
  }

  if (playback.kind === 'hls') {
    let manifestText: string;
    try {
      manifestText = await fetchManifest(playback.streamUrl, deps);
    } catch (error) {
      return handleSourceFailure('ZDF', error, {
        fallbackItem,
        fallbackUrl,
        deps,
        fromManifest: true,
      });
    }
    return buildHlsPlan({
      item: { ...mediaItem, adStatus: playback.adStatus },
      streamUrl: playback.streamUrl,
      manifestText,
      sourceEvidence: playback.adEvidence,
      audioTracksHint: audioTracks,
    });
  }

  return {
    mediaItem: {
      ...mediaItem,
      streamUrl: playback.streamUrl,
      adStatus: playback.adStatus,
      audioTracks,
    },
    kind: 'progressive',
    streamUrl: playback.streamUrl,
    adStatus: playback.adStatus,
    adEvidence: playback.adEvidence,
    audioTracks,
    manifestAudioRenditions: [],
  };
}

export async function resolveKika(
  value: string,
  {
    teaser = null,
    fallbackItem = null,
    fallbackUrl = null,
    titleHint = null,
    deps = {},
  }: {
    teaser?: KikaTeaser | null;
    fallbackItem?: MediaItem | null;
    fallbackUrl?: string | null;
    titleHint?: string | null;
    deps?: AdapterDeps;
  } = {},
): Promise<PlaybackPlan> {
  const id = normalizeKikaVideoId(value);
  if (!id) throw new AppError('UNSUPPORTED', 'This is not a KiKA page link or video ID.');

  const assetsPromise = requestJson<unknown>(
    kikaAssetsUrl(id),
    { headers: { Accept: 'application/json' } },
    deps,
  );
  const channelPromise: Promise<unknown> = teaser
    ? Promise.resolve(null)
    : requestJson<unknown>(
        KIKA_ACKLEY_AD_CHANNEL_URL,
        { headers: { Accept: 'application/json' } },
        deps,
      ).catch(() => null);

  const [assetsResult, channelResult] = await Promise.allSettled([
    assetsPromise,
    channelPromise,
  ]);

  if (assetsResult.status === 'rejected') {
    return handleSourceFailure('KiKA', assetsResult.reason, {
      fallbackItem,
      fallbackUrl,
      deps,
    });
  }

  const assetsData = assetsResult.value;
  let resolvedTeaser: KikaTeaser | null = teaser;
  if (!resolvedTeaser && channelResult.status === 'fulfilled' && channelResult.value) {
    resolvedTeaser = findKikaTeaser(channelResult.value, id);
  }
  const fallbackTitle =
    resolvedTeaser?.title?.trim() ||
    titleHint?.trim() ||
    fallbackItem?.title?.trim() ||
    'KiKA Video';
  const effectiveTeaser: KikaTeaser = {
    ...(resolvedTeaser ?? {}),
    id: resolvedTeaser?.id ?? id,
    title: fallbackTitle,
    videoDetails: resolvedTeaser?.videoDetails ?? {},
  };

  const assets = parseKikaAssets(assetsData as KikaAssetsResponse);
  if (assets.hlsUrl) {
    let manifestText: string;
    try {
      manifestText = await fetchManifest(assets.hlsUrl, deps);
    } catch (error) {
      return handleSourceFailure('KiKA', error, {
        fallbackItem,
        fallbackUrl,
        deps,
        fromManifest: true,
      });
    }
    const result = resolveKikaPlayback({
      teaser: effectiveTeaser,
      assets: assetsData,
      manifestText,
    });
    return buildHlsPlan({
      item: result.mediaItem,
      streamUrl: assets.hlsUrl,
      manifestText,
      sourceEvidence: result.playback.adEvidence,
      audioTracksHint: result.audioTracks,
    });
  }

  if (assets.mp4Url) {
    const result = resolveKikaPlayback({
      teaser: effectiveTeaser,
      assets: assetsData,
      manifestText: null,
    });
    return {
      mediaItem: { ...result.mediaItem, streamUrl: assets.mp4Url },
      kind: 'progressive',
      streamUrl: assets.mp4Url,
      adStatus: result.mediaItem.adStatus,
      adEvidence: result.playback.adEvidence,
      audioTracks: result.audioTracks,
      manifestAudioRenditions: [],
    };
  }

  if (fallbackItem && fallbackUrl) {
    return fallbackPlan(
      fallbackItem,
      fallbackUrl,
      'KiKA: This item has no playable asset. Using the MediathekViewWeb fallback stream.',
      deps,
    );
  }
  throw new AppError('UNAVAILABLE', 'This KiKA item has no playable stream.');
}

export async function resolveDirectHls(
  url: string,
  deps: AdapterDeps = {},
): Promise<PlaybackPlan> {
  if (!isHlsUrl(url)) {
    throw new AppError('UNSUPPORTED', 'The link is not an HLS .m3u8 link.');
  }
  const manifestText = await fetchManifest(url, deps);
  const mediaItem: MediaItem = {
    id: `url-${shortHash(url)}`,
    source: 'mediathekview',
    title: 'Pasted HLS stream',
    publicUrl: '',
    streamUrl: url,
    adStatus: AD_STATUS.UNVERIFIED,
    audioTracks: [],
  };
  return buildHlsPlan({
    item: mediaItem,
    streamUrl: url,
    manifestText,
    sourceEvidence: AD_EVIDENCE.NONE,
  });
}

async function resolveMvwHlsFallback(
  item: MediaItem,
  url: string,
  deps: AdapterDeps,
): Promise<PlaybackPlan> {
  const manifestText = await fetchManifest(url, deps);
  return buildHlsPlan({
    item: { ...item, adStatus: AD_STATUS.UNVERIFIED },
    streamUrl: url,
    manifestText,
    sourceEvidence: AD_EVIDENCE.NONE,
  });
}

export async function resolveMvwItem(
  item: MediaItem,
  deps: AdapterDeps = {},
): Promise<PlaybackPlan> {
  const plan = resolveMvwPlaybackPlan(item);
  switch (plan.strategy) {
    case 'zdf-futura':
      return resolveZdf(plan.documentId, {
        fallbackItem: item,
        fallbackUrl: plan.fallbackUrl,
        deps,
      });
    case 'kika-assets':
      return resolveKika(plan.videoId, {
        fallbackItem: item,
        fallbackUrl: plan.fallbackUrl,
        deps,
      });
    case 'progressive': {
      if (isHlsUrl(plan.url)) return resolveMvwHlsFallback(item, plan.url, deps);
      const mediaItem: MediaItem = {
        ...item,
        streamUrl: plan.url,
        adStatus: AD_STATUS.UNVERIFIED,
        audioTracks: [],
      };
      return {
        mediaItem,
        kind: 'progressive',
        streamUrl: plan.url,
        adStatus: AD_STATUS.UNVERIFIED,
        adEvidence: AD_EVIDENCE.NONE,
        audioTracks: [],
        manifestAudioRenditions: [],
      };
    }
    case 'unavailable':
    default:
      throw new AppError('UNAVAILABLE', 'No playable stream is available for this item.');
  }
}

export async function resolveRestoredItem(
  last: {
    id: string;
    source: MediaSourceId;
    title: string;
    publicUrl: string;
  },
  deps: AdapterDeps = {},
): Promise<PlaybackPlan> {
  const storedItem: MediaItem = {
    id: last.id,
    source: last.source,
    title: last.title,
    publicUrl: last.publicUrl,
    adStatus: AD_STATUS.UNVERIFIED,
    audioTracks: [],
  };

  // Stream URLs are never stored. Look the item up in MediathekViewWeb again to
  // recover a fallback stream URL. A failed lookup is not fatal.
  let fallbackItem: MediaItem | null = null;
  let fallbackUrl: string | null = null;
  if (last.title.trim()) {
    try {
      const sources: Array<'zdf' | 'kika'> =
        last.source === 'zdf' || last.source === 'kika' ? [last.source] : ['zdf', 'kika'];
      const candidates = await searchMediathekView(last.title, { sources, deps });
      const match =
        candidates.find((item) => item.publicUrl === last.publicUrl) ??
        candidates.find((item) => item.id && item.id === last.id) ??
        candidates.find((item) => item.title.trim() === last.title.trim());
      if (match?.streamUrl) {
        fallbackUrl = match.streamUrl;
        fallbackItem = {
          ...storedItem,
          series: match.series,
          description: match.description,
          durationSeconds: match.durationSeconds,
          streamUrl: match.streamUrl,
        };
      }
    } catch (error) {
      if (error instanceof AppError && error.code === 'ABORT') throw error;
    }
  }

  if (zdfDocumentIdFromUrl(last.publicUrl)) {
    return resolveZdf(last.publicUrl, { fallbackItem, fallbackUrl, deps });
  }
  if (kikaVideoIdFromUrl(last.publicUrl)) {
    return resolveKika(last.publicUrl, {
      fallbackItem,
      fallbackUrl,
      titleHint: last.title,
      deps,
    });
  }
  if (fallbackItem) {
    return resolveMvwItem(fallbackItem, deps);
  }
  throw new AppError('UNSUPPORTED', 'This saved title cannot be resolved again.');
}

export async function resolvePastedUrl(
  input: string,
  deps: AdapterDeps = {},
): Promise<PlaybackPlan> {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new AppError('UNSUPPORTED', 'Paste a ZDF, KiKA, or .m3u8 link first.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError('UNSUPPORTED', 'Enter a full link that starts with https://.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('UNSUPPORTED', 'Only http:// and https:// links are supported.');
  }

  if (isHlsUrl(trimmed)) return resolveDirectHls(trimmed, deps);
  if (zdfDocumentIdFromUrl(trimmed)) return resolveZdf(trimmed, { deps });
  if (kikaVideoIdFromUrl(trimmed)) return resolveKika(trimmed, { deps });
  throw new AppError(
    'UNSUPPORTED',
    'Unsupported link. Paste a zdf.de page, a kika.de page, or a public .m3u8 link.',
  );
}
