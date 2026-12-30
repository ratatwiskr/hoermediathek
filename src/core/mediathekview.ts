import {
  AD_STATUS,
  classifyAdStatus,
  hasAdTextMarker,
  hasAdUrlMarker,
} from './ad-status.js';
import { kikaVideoIdFromUrl } from './kika.js';
import { zdfDocumentIdFromUrl } from './zdf.js';
import type { MediaItem, MediaSourceId } from './types.js';

export const MVW_QUERY_URL = 'https://mediathekviewweb.de/api/query';

export interface MvwQueryOptions {
  terms?: string[];
  channels?: string[];
  size?: number;
  offset?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  future?: boolean;
  durationMin?: number;
  durationMax?: number;
}

export interface MvwQueryBody {
  queries: Array<{ fields: string[]; query: string }>;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  future: boolean;
  offset: number;
  size: number;
  duration_min?: number;
  duration_max?: number;
}

export interface MvwRawItem {
  id?: string;
  channel?: string;
  topic?: string;
  title?: string;
  description?: string;
  duration?: number;
  url_website?: string;
  url_video?: string;
  url_video_low?: string;
  url_video_hd?: string;
  episode?: string;
  timestamp?: number;
  filmlisteTimestamp?: number;
}

export type MvwPlaybackPlan =
  | { strategy: 'zdf-futura'; documentId: string; fallbackUrl: string | null }
  | { strategy: 'kika-assets'; videoId: string; fallbackUrl: string | null }
  | { strategy: 'progressive'; url: string }
  | { strategy: 'unavailable' };

/**
 * Build a MediathekViewWeb /api/query body.
 * Queries with the same field set are OR-ed by the server; different field sets are AND-ed.
 */
export function buildMvwQuery({
  terms = [],
  channels = [],
  size = 20,
  offset = 0,
  sortBy = 'filmlisteTimestamp',
  sortOrder = 'desc',
  future = false,
  durationMin,
  durationMax,
}: MvwQueryOptions = {}): MvwQueryBody {
  const queries: Array<{ fields: string[]; query: string }> = [];

  for (const term of terms.map((value) => String(value).trim()).filter(Boolean)) {
    queries.push({ fields: ['topic', 'title'], query: term });
  }
  for (const channel of channels.map((value) => String(value).trim()).filter(Boolean)) {
    queries.push({ fields: ['channel'], query: channel });
  }

  const body: MvwQueryBody = { queries, sortBy, sortOrder, future, offset, size };
  if (durationMin !== undefined) body.duration_min = durationMin;
  if (durationMax !== undefined) body.duration_max = durationMax;
  return body;
}

export function mapMvwSource(channel: unknown): MediaSourceId {
  const normalized = String(channel ?? '').trim().toLowerCase();
  if (normalized === 'zdf' || normalized.startsWith('zdf')) return 'zdf';
  if (normalized === 'kika') return 'kika';
  return 'mediathekview';
}

/**
 * MediathekViewWeb results stay unverified until a stream adapter resolves AD evidence.
 * Title text and URL text are hints only (Spec 004).
 */
export function parseMvwItem(raw: MvwRawItem = {}): MediaItem {
  const title = raw.title ?? '';
  const publicUrl = raw.url_website ?? '';

  const publishedAt = Number.isFinite(raw.filmlisteTimestamp)
    ? raw.filmlisteTimestamp
    : Number.isFinite(raw.timestamp)
      ? raw.timestamp
      : undefined;

  return {
    id: raw.id ?? '',
    source: mapMvwSource(raw.channel),
    title,
    series: raw.topic || undefined,
    episode: typeof raw.episode === 'string' && raw.episode.trim() ? raw.episode.trim() : undefined,
    description: raw.description || undefined,
    durationSeconds: Number.isFinite(raw.duration) ? raw.duration : undefined,
    publicUrl,
    streamUrl: raw.url_video || raw.url_video_low || raw.url_video_hd || undefined,
    publishedAt,
    adStatus: AD_STATUS.UNVERIFIED,
    audioTracks: [],
  };
}

export function hasMvwAdHint(item: Pick<MediaItem, 'title' | 'description' | 'publicUrl' | 'streamUrl'>): boolean {
  return [item.title, item.description, item.publicUrl, item.streamUrl].some(
    (value) => hasAdTextMarker(value) || hasAdUrlMarker(value),
  );
}

export function parseMvwResponse(json: unknown): MediaItem[] {
  const payload = json && typeof json === 'object' ? (json as { result?: { results?: unknown } }) : null;
  const results = Array.isArray(payload?.result?.results)
    ? (payload.result.results as MvwRawItem[])
    : [];
  return results.map((raw) => parseMvwItem(raw));
}

/**
 * Decide which source adapter can resolve a stream for an MVW result.
 * The MVW progressive URL stays available as a fallback.
 */
export function resolveMvwPlaybackPlan(
  item: { publicUrl?: string | null; streamUrl?: string | null } = {},
): MvwPlaybackPlan {
  const zdfId = zdfDocumentIdFromUrl(item.publicUrl);
  if (zdfId) {
    return { strategy: 'zdf-futura', documentId: zdfId, fallbackUrl: item.streamUrl ?? null };
  }

  const kikaId = kikaVideoIdFromUrl(item.publicUrl);
  if (kikaId) {
    return { strategy: 'kika-assets', videoId: kikaId, fallbackUrl: item.streamUrl ?? null };
  }

  if (item.streamUrl) return { strategy: 'progressive', url: item.streamUrl };
  return { strategy: 'unavailable' };
}

export async function fetchMvwSearch(
  options: MvwQueryOptions = {},
  {
    fetchImpl = globalThis.fetch,
    url = MVW_QUERY_URL,
    signal,
  }: { fetchImpl?: typeof fetch; url?: string; signal?: AbortSignal } = {},
): Promise<MediaItem[] | null> {
  if (typeof fetchImpl !== 'function') return null;
  const init: RequestInit = {
    method: 'POST',
    // text/plain keeps this a CORS simple request. OPTIONS has no CORS headers.
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify(buildMvwQuery(options)),
  };
  if (signal) init.signal = signal;
  const response = await fetchImpl(url, init);
  if (!response?.ok) return null;
  return parseMvwResponse(await response.json());
}

export { classifyAdStatus };
