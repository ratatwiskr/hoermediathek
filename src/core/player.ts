import { AD_EVIDENCE } from './ad-status.js';
import { applyAdAudioSelection, parseMasterPlaylist } from './hls-playlist.js';
import type { AdEvidence, AdSelection, HlsLikePlayer, ParsedMasterPlaylist } from './types.js';

export const HLS_MANIFEST_PARSED_EVENT = 'hlsManifestParsed';

export interface AdSelectionWithManifest extends AdSelection {
  manifest: ParsedMasterPlaylist | null;
}

/**
 * Attach hls.js MANIFEST_PARSED handling: parse the master playlist and select the
 * audio-description rendition. Returned values are safe to show in the UI.
 */
export function attachAdTrackSelection(
  hlsLike: HlsLikePlayer | null | undefined,
  manifestText: string | null | undefined,
  {
    eventName = HLS_MANIFEST_PARSED_EVENT,
    sourceEvidence = AD_EVIDENCE.NONE,
    onResult,
  }: {
    eventName?: string;
    sourceEvidence?: AdEvidence;
    onResult?: (result: AdSelectionWithManifest) => void;
  } = {},
): () => AdSelectionWithManifest {
  const handler = (): AdSelectionWithManifest => {
    let manifest: ParsedMasterPlaylist | null = null;
    try {
      manifest = manifestText ? parseMasterPlaylist(manifestText) : null;
    } catch {
      manifest = null;
    }

    const result = applyAdAudioSelection(hlsLike, {
      manifestAudioTracks: manifest?.audioRenditions ?? [],
      sourceEvidence,
    });
    const withManifest: AdSelectionWithManifest = { ...result, manifest };
    if (typeof onResult === 'function') onResult(withManifest);
    return withManifest;
  };

  if (typeof hlsLike?.on === 'function') {
    hlsLike.on(eventName, handler);
  }
  return handler;
}
