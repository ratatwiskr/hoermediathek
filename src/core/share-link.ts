export const SHARE_TITLE_MAX_LENGTH = 120;

export interface SharePayload {
  pageUrl: string;
  seconds: number;
  title: string;
}

export type ShareParseResult =
  | { status: 'none' }
  | { status: 'invalid' }
  | { status: 'ok'; payload: SharePayload };

/**
 * Only HTTPS page URLs on zdf.de or kika.de are accepted in share links.
 */
export function isShareablePageUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  const hostAllowed =
    host === 'zdf.de' || host.endsWith('.zdf.de') || host === 'kika.de' || host.endsWith('.kika.de');
  if (!hostAllowed) return false;
  const path = url.pathname.replace(/\/+$/, '');
  if (path.length <= 1) return false;
  return !/\.(?:m3u8|mp4|ts|mp3|json)$/i.test(path);
}

export function clampShareTitle(title: unknown): string {
  const text = String(title ?? '');
  return Array.from(text).slice(0, SHARE_TITLE_MAX_LENGTH).join('');
}

export function buildShareHash({ pageUrl, seconds, title }: SharePayload): string {
  if (!isShareablePageUrl(pageUrl)) {
    throw new Error('The item has no shareable ZDF or KiKA page URL.');
  }
  const safeSeconds =
    typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
      ? Math.floor(seconds)
      : 0;
  const safeTitle = clampShareTitle(title);
  return `#play=${encodeURIComponent(pageUrl)}&t=${safeSeconds}&n=${encodeURIComponent(safeTitle)}`;
}

export function parseShareHash(hash: unknown): ShareParseResult {
  const raw = String(hash ?? '').replace(/^#/, '');
  if (!raw) return { status: 'none' };
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(raw);
  } catch {
    return { status: 'invalid' };
  }
  if (!params.has('play')) return { status: 'none' };

  const play = params.get('play') ?? '';
  if (!isShareablePageUrl(play)) return { status: 'invalid' };

  const rawSeconds = params.get('t');
  let seconds = 0;
  if (rawSeconds !== null && rawSeconds !== '') {
    if (!/^\d+(?:\.\d+)?$/.test(rawSeconds)) return { status: 'invalid' };
    const parsed = Number(rawSeconds);
    if (!Number.isFinite(parsed) || parsed < 0) return { status: 'invalid' };
    seconds = Math.floor(parsed);
  }

  const title = clampShareTitle(params.get('n') ?? '');
  return { status: 'ok', payload: { pageUrl: play, seconds, title } };
}
