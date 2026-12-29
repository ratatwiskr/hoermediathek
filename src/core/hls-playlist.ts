import { AD_EVIDENCE, hasAdTextMarker } from './ad-status.js';
import type {
  AdEvidence,
  AdSelection,
  AudioTrack,
  HlsLikePlayer,
  MasterVariant,
  ParsedMasterPlaylist,
} from './types.js';

const AD_CHARACTERISTIC = /public\.accessibility\.describes-video/i;

export function isAdAudioLabel(label: unknown): boolean {
  if (typeof label !== 'string' || label.length === 0) return false;
  return (
    hasAdTextMarker(label) ||
    AD_CHARACTERISTIC.test(label) ||
    /audio[-\s]?description/i.test(label) ||
    /descriptive/i.test(label)
  );
}

export function hasAdCharacteristic(characteristics: unknown): boolean {
  return typeof characteristics === 'string' && AD_CHARACTERISTIC.test(characteristics);
}

/**
 * Parse an HLS attribute list. Quoted values may contain commas and equals signs.
 */
export function parseAttributeList(input: unknown): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (typeof input !== 'string') return attrs;

  let index = 0;
  while (index < input.length) {
    while (index < input.length && (input[index] === ',' || input[index] === ' ')) index += 1;
    if (index >= input.length) break;

    const equals = input.indexOf('=', index);
    if (equals === -1) break;

    const key = input.slice(index, equals).trim();
    index = equals + 1;
    let value = '';

    if (input[index] === '"') {
      index += 1;
      const start = index;
      while (index < input.length && input[index] !== '"') index += 1;
      value = input.slice(start, index);
      index += 1;
    } else {
      const start = index;
      while (index < input.length && input[index] !== ',') index += 1;
      value = input.slice(start, index).trim();
    }

    if (key) attrs[key] = value;
    if (input[index] === ',') index += 1;
  }

  return attrs;
}

export function isAdRendition(attrs: Record<string, string> = {}): boolean {
  const characteristics = String(attrs.CHARACTERISTICS ?? '');
  if (hasAdCharacteristic(characteristics)) return true;
  if (/audiodeskription|audio[-\s]?description|describes-video|descriptive/i.test(characteristics)) {
    return true;
  }
  return isAdAudioLabel(attrs.NAME) || isAdAudioLabel(attrs['GROUP-ID']);
}

/**
 * Evidence for one audio rendition. Only an AD rendition has evidence.
 * The RFC 8216 describes-video characteristic is stronger than a label.
 */
export function evidenceForRendition(
  rendition:
    | {
        name?: string;
        label?: string;
        groupId?: string;
        characteristics?: string;
        isAudioDescription?: boolean;
      }
    | null
    | undefined,
): AdEvidence {
  if (!rendition) return AD_EVIDENCE.NONE;
  const characteristics = String(rendition.characteristics ?? '');
  const marked =
    rendition.isAudioDescription === true ||
    isAdAudioLabel(rendition.name) ||
    isAdAudioLabel(rendition.label) ||
    isAdAudioLabel(rendition.groupId) ||
    isAdAudioLabel(characteristics);
  if (!marked) return AD_EVIDENCE.NONE;
  return hasAdCharacteristic(characteristics)
    ? AD_EVIDENCE.MANIFEST_CHARACTERISTIC
    : AD_EVIDENCE.MANIFEST_LABEL;
}

/**
 * Parse the audio renditions and variants we need from an HLS master playlist.
 */
export function parseMasterPlaylist(text: unknown): ParsedMasterPlaylist {
  const audioRenditions: ParsedMasterPlaylist['audioRenditions'] = [];
  const variants: MasterVariant[] = [];
  const lines = typeof text === 'string' ? text.split(/\r?\n/) : [];
  let pendingVariant: Omit<MasterVariant, 'uri'> | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXT-X-MEDIA:')) {
      const attrs = parseAttributeList(line.slice('#EXT-X-MEDIA:'.length));
      if (attrs.TYPE !== 'AUDIO') continue;

      audioRenditions.push({
        index: audioRenditions.length,
        groupId: attrs['GROUP-ID'] ?? '',
        name: attrs.NAME ?? '',
        language: attrs.LANGUAGE ?? '',
        default: attrs.DEFAULT === 'YES',
        autoselect: attrs.AUTOSELECT === 'YES',
        channels: attrs.CHANNELS ?? '',
        characteristics: attrs.CHARACTERISTICS ?? '',
        uri: attrs.URI ?? '',
        isAudioDescription: isAdRendition(attrs),
      });
      continue;
    }

    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const attrs = parseAttributeList(line.slice('#EXT-X-STREAM-INF:'.length));
      pendingVariant = {
        bandwidth: Number(attrs.BANDWIDTH ?? 0),
        averageBandwidth: Number(attrs['AVERAGE-BANDWIDTH'] ?? 0),
        resolution: attrs.RESOLUTION ?? '',
        codecs: attrs.CODECS ?? '',
        audioGroup: attrs.AUDIO ?? '',
      };
      continue;
    }

    if (line.startsWith('#')) continue;

    if (pendingVariant) {
      variants.push({ ...pendingVariant, uri: line });
      pendingVariant = null;
    }
  }

  const adRenditionIndex = audioRenditions.findIndex((rendition) => rendition.isAudioDescription);
  return {
    audioRenditions,
    variants,
    adRenditionIndex,
    adEvidence:
      adRenditionIndex >= 0
        ? evidenceForRendition(audioRenditions[adRenditionIndex])
        : AD_EVIDENCE.NONE,
  };
}

type TrackLike = NonNullable<HlsLikePlayer['audioTracks']>[number];

function isAdTrack(
  track: TrackLike | null | undefined,
  index: number,
  manifestAudioTracks: ParsedMasterPlaylist['audioRenditions'] | null | undefined,
  trackCount: number,
): boolean {
  if (!track) return false;
  if (track.isAudioDescription === true) return true;
  if (
    isAdAudioLabel(track.name) ||
    isAdAudioLabel(track.label) ||
    isAdAudioLabel(track.groupId) ||
    isAdAudioLabel(track.characteristics)
  ) {
    return true;
  }
  // Track indices match manifest renditions only when the lists have the same length.
  return (
    Array.isArray(manifestAudioTracks) &&
    manifestAudioTracks.length === trackCount &&
    manifestAudioTracks[index]?.isAudioDescription === true
  );
}

export function findAdTrackIndex(
  tracks: HlsLikePlayer['audioTracks'] | null | undefined,
  manifestAudioTracks: ParsedMasterPlaylist['audioRenditions'] | null | undefined = [],
): number {
  if (!Array.isArray(tracks)) return -1;
  return tracks.findIndex((track, index) =>
    isAdTrack(track, index, manifestAudioTracks, tracks.length),
  );
}

function evidenceForTrack(
  track: TrackLike,
  index: number,
  manifestAudioTracks: ParsedMasterPlaylist['audioRenditions'],
  sourceEvidence: AdEvidence,
  trackCount: number,
): AdEvidence {
  if (sourceEvidence && sourceEvidence !== AD_EVIDENCE.NONE) return sourceEvidence;
  const rendition = manifestAudioTracks.length === trackCount ? manifestAudioTracks[index] : undefined;
  const evidence = evidenceForRendition({
    name: track.name ?? rendition?.name,
    label: track.label,
    groupId: track.groupId ?? rendition?.groupId,
    characteristics: track.characteristics ?? rendition?.characteristics,
    isAudioDescription: true,
  });
  return evidence === AD_EVIDENCE.NONE ? AD_EVIDENCE.MANIFEST_LABEL : evidence;
}

export interface SelectionOptions {
  manifestAudioTracks?: ParsedMasterPlaylist['audioRenditions'];
  sourceEvidence?: AdEvidence;
}

/**
 * Describe a manual audio-track choice. Standard tracks carry adEvidence `none`.
 */
export function buildAudioSelection({
  tracks,
  selectedIndex,
  manifestAudioTracks = [],
  sourceEvidence = AD_EVIDENCE.NONE,
}: {
  tracks: AudioTrack[] | HlsLikePlayer['audioTracks'];
  selectedIndex: number | null;
  manifestAudioTracks?: ParsedMasterPlaylist['audioRenditions'];
  sourceEvidence?: AdEvidence;
}): AdSelection {
  const list: TrackLike[] = Array.isArray(tracks) ? tracks : [];
  const manifestAdAvailable = manifestAudioTracks.some(
    (rendition) => rendition.isAudioDescription === true,
  );
  const adAvailable = list.some((track, index) =>
    isAdTrack(track, index, manifestAudioTracks, list.length),
  );

  if (selectedIndex === null || selectedIndex < 0 || selectedIndex >= list.length) {
    return {
      status: 'no-audio-tracks',
      adAvailable,
      manifestAdAvailable,
      selectedIndex: null,
      selectedName: null,
      reason: 'selected-track-not-available',
      adEvidence: AD_EVIDENCE.NONE,
    };
  }

  const track = list[selectedIndex];
  const selectedName = track?.name ?? track?.label ?? null;

  if (isAdTrack(track, selectedIndex, manifestAudioTracks, list.length)) {
    return {
      status: 'ad-selected',
      adAvailable,
      manifestAdAvailable,
      selectedIndex,
      selectedName,
      reason: null,
      adEvidence: evidenceForTrack(
        track,
        selectedIndex,
        manifestAudioTracks,
        sourceEvidence,
        list.length,
      ),
    };
  }

  return {
    status: 'standard-fallback',
    adAvailable,
    manifestAdAvailable,
    selectedIndex,
    selectedName,
    reason: 'standard-track-selected',
    adEvidence: AD_EVIDENCE.NONE,
  };
}

/**
 * Select the audio-description track in an hls.js-like player after MANIFEST_PARSED.
 * Returns a status that the UI must show. It never reports AD when no AD track exists.
 */
export function applyAdAudioSelection(
  player: HlsLikePlayer | null | undefined,
  {
    manifestAudioTracks = [],
    sourceEvidence = AD_EVIDENCE.NONE,
  }: SelectionOptions = {},
): AdSelection {
  const manifestAdAvailable = manifestAudioTracks.some(
    (rendition) => rendition.isAudioDescription === true,
  );
  const tracks = player?.audioTracks;

  if (!Array.isArray(tracks) || tracks.length === 0) {
    return {
      status: 'no-audio-tracks',
      adAvailable: false,
      manifestAdAvailable,
      selectedIndex: null,
      selectedName: null,
      reason: 'player-exposes-no-alternative-audio-tracks',
      adEvidence: AD_EVIDENCE.NONE,
    };
  }

  const index = findAdTrackIndex(tracks, manifestAudioTracks);
  if (index === -1) {
    return {
      status: 'standard-fallback',
      adAvailable: false,
      manifestAdAvailable,
      selectedIndex: null,
      selectedName: null,
      reason: manifestAdAvailable ? 'ad-track-not-exposed' : 'no-ad-track-in-manifest',
      adEvidence: AD_EVIDENCE.NONE,
    };
  }

  if (player) player.audioTrack = index;
  const selection = buildAudioSelection({
    tracks,
    selectedIndex: index,
    manifestAudioTracks,
    sourceEvidence,
  });
  const selected = tracks[index];
  return {
    ...selection,
    selectedName: selected?.name ?? selected?.label ?? selection.selectedName,
    reason: null,
  };
}
