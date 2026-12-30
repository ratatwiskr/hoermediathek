export type AdStatus =
  | 'separate-hoerfilm'
  | 'separate-ad-track'
  | 'mixed-ad-track'
  | 'unverified'
  | 'not-ad';

export type AdEvidence =
  | 'source-ad-entry'
  | 'source-ad-class'
  | 'manifest-characteristic'
  | 'manifest-label'
  | 'user-listening-test'
  | 'none';

export type AdSelectionStatus = 'ad-selected' | 'standard-fallback' | 'no-audio-tracks';

export type PlaybackKind = 'hls' | 'progressive' | 'none';

export type MediaSourceId = 'zdf' | 'kika' | 'mediathekview';

export interface AudioTrack {
  id: string;
  language?: string;
  label?: string;
  isAudioDescription?: boolean;
  channels?: number;
  codec?: string;
  isDefault?: boolean;
}

export interface MediaItem {
  id: string;
  source: MediaSourceId;
  title: string;
  series?: string;
  episode?: string;
  description?: string;
  durationSeconds?: number;
  ageRating?: string;
  publicUrl: string;
  streamUrl?: string;
  /** Publication or film-list timestamp in seconds, used to order duplicate variants. */
  publishedAt?: number;
  adStatus: AdStatus;
  audioTracks?: AudioTrack[];
  lastVerifiedAt?: string;
}

export interface AudioRendition {
  index: number;
  groupId: string;
  name: string;
  language: string;
  default: boolean;
  autoselect: boolean;
  channels: string;
  characteristics: string;
  uri: string;
  isAudioDescription: boolean;
}

export interface MasterVariant {
  bandwidth: number;
  averageBandwidth: number;
  resolution: string;
  codecs: string;
  audioGroup: string;
  uri: string;
}

export interface ParsedMasterPlaylist {
  audioRenditions: AudioRendition[];
  variants: MasterVariant[];
  adRenditionIndex: number;
  adEvidence: AdEvidence;
}

export interface AdSelection {
  status: AdSelectionStatus;
  adAvailable: boolean;
  manifestAdAvailable: boolean;
  selectedIndex: number | null;
  selectedName: string | null;
  reason: string | null;
  adEvidence: AdEvidence;
}

export interface HlsLikePlayer {
  audioTracks?: Array<{
    name?: string;
    label?: string;
    lang?: string;
    language?: string;
    groupId?: string;
    characteristics?: string;
    isAudioDescription?: boolean;
    channels?: number | string;
    default?: boolean;
    isDefault?: boolean;
  }>;
  audioTrack?: number | null;
  on?: (eventName: string, handler: (...args: unknown[]) => void) => void;
}

export interface ZdfStream {
  url: string;
  class: string | null;
  quality: string | null;
  mimeType: string | null;
  type: string | null;
  language: string | null;
  isHls: boolean;
  isAudioDescription: boolean;
}

export interface ZdfPlayback {
  kind: PlaybackKind;
  streamUrl: string | null;
  streamClass: string | null;
  quality: string | null;
  isAdStream: boolean;
  streams: ZdfStream[];
  adStatus: AdStatus;
  adEvidence: AdEvidence;
}

export interface ZdfResolution {
  mediaItem: MediaItem;
  audioTracks: AudioTrack[];
  playback: ZdfPlayback;
}

export interface KikaAssetStream {
  url: string;
  width: number | null;
  height: number | null;
  profileName: string | null;
  bitrate: number | null;
}

export interface KikaAssetInfo {
  hlsUrl: string | null;
  mp4Url: string | null;
  mp4Streams: KikaAssetStream[];
  audioTracksHint: AudioTrack[];
  subtitleUrl: string | null;
}

export interface KikaPlayback {
  kind: PlaybackKind;
  streamUrl: string | null;
  hlsUrl: string | null;
  mp4Url: string | null;
  isAdStream: boolean;
  adRenditionIndex: number;
  audioRenditions: AudioRendition[];
  mp4Streams: KikaAssetStream[];
  subtitleUrl: string | null;
  adStatus: AdStatus;
  adEvidence: AdEvidence;
}

export interface KikaResolution {
  mediaItem: MediaItem;
  audioTracks: AudioTrack[];
  playback: KikaPlayback;
}

export interface PlaybackPlan {
  mediaItem: MediaItem;
  kind: PlaybackKind;
  streamUrl: string | null;
  adStatus: AdStatus;
  adEvidence: AdEvidence;
  audioTracks: AudioTrack[];
  manifestAudioRenditions: AudioRendition[];
  note?: string;
  fallbackUsed?: boolean;
}
