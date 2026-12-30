import Hls from 'hls.js';
import { AD_EVIDENCE } from '../core/ad-status.js';
import {
  applyAdAudioSelection,
  buildAudioSelection,
  isAdAudioLabel,
} from '../core/hls-playlist.js';
import type {
  AdEvidence,
  AdSelection,
  AudioRendition,
  AudioTrack,
  HlsLikePlayer,
  PlaybackPlan,
} from '../core/types.js';

export type PlayerMode = 'none' | 'hls' | 'native' | 'progressive';

export interface StreamPlayerCallbacks {
  onTracks: (tracks: AudioTrack[], selection: AdSelection | null, activeIndex: number | null) => void;
  onError: (message: string) => void;
  onReady?: () => void;
}

type RawHlsTrack = NonNullable<HlsLikePlayer['audioTracks']>[number] & {
  audioCodec?: string;
  codec?: string;
};

function channelNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return undefined;
  const parsed = parseInt(raw.split('/')[0] ?? '', 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export class StreamPlayer {
  readonly video: HTMLVideoElement;
  private readonly callbacks: StreamPlayerCallbacks;
  private hls: Hls | null = null;
  private plan: PlaybackPlan | null = null;
  private manifestAudio: AudioRendition[] = [];
  private sourceEvidence: AdEvidence = AD_EVIDENCE.NONE;
  private tracks: AudioTrack[] = [];
  private selection: AdSelection | null = null;
  private userSelected = false;
  private activeMode: PlayerMode = 'none';
  private loadToken = 0;
  private readyEmitted = false;
  private noTracksTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(video: HTMLVideoElement, callbacks: StreamPlayerCallbacks) {
    this.video = video;
    this.callbacks = callbacks;
  }

  get mode(): PlayerMode {
    return this.activeMode;
  }

  get activeTrackIndex(): number | null {
    if (this.hls && typeof this.hls.audioTrack === 'number') return this.hls.audioTrack;
    return this.selection?.selectedIndex ?? null;
  }

  get currentSelection(): AdSelection | null {
    return this.selection;
  }

  load(plan: PlaybackPlan): void {
    this.reset();
    const token = ++this.loadToken;
    this.plan = plan;
    this.manifestAudio = plan.manifestAudioRenditions;
    this.sourceEvidence = plan.adEvidence;
    this.userSelected = false;

    if (!plan.streamUrl || plan.kind === 'none') {
      this.activeMode = 'none';
      this.callbacks.onError('No playable stream is available for this item.');
      return;
    }

    if (plan.kind === 'hls') {
      if (Hls.isSupported()) {
        this.activeMode = 'hls';
        this.attachHls(plan.streamUrl, token);
      } else if (this.video.canPlayType('application/vnd.apple.mpegurl')) {
        this.activeMode = 'native';
        this.video.src = plan.streamUrl;
        this.selection = this.noTracksSelection('native-hls-has-no-track-list');
        this.emitTracks();
        this.emitReady();
      } else {
        this.activeMode = 'none';
        this.callbacks.onError(
          'This browser cannot play HLS. Use a browser with Media Source Extensions or native HLS support.',
        );
      }
      return;
    }

    this.activeMode = 'progressive';
    this.video.src = plan.streamUrl;
    this.selection = null;
    this.emitTracks();
    this.emitReady();
  }

  selectTrack(index: number): boolean {
    if (!this.hls || !this.tracks[index]) return false;
    this.userSelected = true;
    this.hls.audioTrack = index;
    this.selection = buildAudioSelection({
      tracks: this.tracks,
      selectedIndex: index,
      manifestAudioTracks: this.manifestAudio,
      sourceEvidence: this.sourceEvidence,
    });
    this.emitTracks();
    return true;
  }

  reset(): void {
    this.loadToken += 1;
    if (this.noTracksTimer) {
      clearTimeout(this.noTracksTimer);
      this.noTracksTimer = null;
    }
    if (this.hls) {
      try {
        this.hls.destroy();
      } catch {
        // Ignore cleanup errors from a failed hls.js instance.
      }
      this.hls = null;
    }
    this.video.pause();
    this.video.removeAttribute('src');
    try {
      this.video.load();
    } catch {
      // Ignore media reset errors.
    }
    this.plan = null;
    this.manifestAudio = [];
    this.sourceEvidence = AD_EVIDENCE.NONE;
    this.tracks = [];
    this.selection = null;
    this.userSelected = false;
    this.activeMode = 'none';
    this.readyEmitted = false;
  }

  destroy(): void {
    this.reset();
  }

  private noTracksSelection(reason: string): AdSelection {
    return {
      status: 'no-audio-tracks',
      adAvailable: false,
      manifestAdAvailable: this.manifestAudio.some((rendition) => rendition.isAudioDescription),
      selectedIndex: null,
      selectedName: null,
      reason,
      adEvidence: AD_EVIDENCE.NONE,
    };
  }

  private attachHls(streamUrl: string, token: number): void {
    const hls = new Hls({ debug: false });
    this.hls = hls;

    hls.on(Hls.Events.MEDIA_ATTACHED, () => {
      if (token !== this.loadToken) return;
      hls.loadSource(streamUrl);
    });

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (token !== this.loadToken) return;
      this.refreshAudioTracks();
      this.emitReady();
      if (!this.selection) {
        this.noTracksTimer = setTimeout(() => {
          if (token === this.loadToken && !this.selection) this.refreshAudioTracks(true);
        }, 300);
      }
    });

    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
      if (token !== this.loadToken) return;
      this.refreshAudioTracks();
    });

    hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, () => {
      if (token !== this.loadToken) return;
      this.emitTracks();
    });

    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (token !== this.loadToken || !data.fatal) return;
      this.handleFatalError(data.type, data.response);
    });

    hls.attachMedia(this.video);
  }

  private handleFatalError(type: string, response: { code?: number } | undefined): void {
    const status = typeof response?.code === 'number' ? response.code : null;
    if (type === Hls.ErrorTypes.NETWORK_ERROR) {
      this.callbacks.onError(
        status
          ? `Playback failed: the stream could not be loaded (HTTP ${status}). It may be blocked by CORS, network, or region.`
          : 'Playback failed: the stream could not be loaded. It may be blocked by CORS, network, or region.',
      );
      return;
    }
    if (type === Hls.ErrorTypes.MEDIA_ERROR) {
      this.callbacks.onError('Playback failed: this browser cannot play this stream format.');
      return;
    }
    this.callbacks.onError('Playback failed: the stream could not be played.');
  }

  private normalizeTracks(raw: RawHlsTrack[]): AudioTrack[] {
    return raw.map((track, index) => {
      const rendition = this.manifestAudio[index];
      const label = track.name ?? track.label ?? (rendition?.name || undefined);
      const characteristics = track.characteristics ?? rendition?.characteristics;
      const groupId = track.groupId ?? rendition?.groupId;
      const isAudioDescription =
        track.isAudioDescription === true ||
        rendition?.isAudioDescription === true ||
        isAdAudioLabel(label) ||
        isAdAudioLabel(groupId) ||
        isAdAudioLabel(characteristics);
      return {
        id: String(index),
        label,
        language: track.lang ?? track.language ?? (rendition?.language || undefined),
        isAudioDescription,
        channels: channelNumber(track.channels ?? rendition?.channels),
        codec: track.audioCodec ?? track.codec,
        isDefault: Boolean(track.default ?? track.isDefault ?? rendition?.default),
      };
    });
  }

  private refreshAudioTracks(force = false): void {
    if (!this.hls || !this.plan) return;
    const rawTracks = this.hls.audioTracks as RawHlsTrack[] | undefined;

    if (!Array.isArray(rawTracks) || rawTracks.length === 0) {
      if (!force && this.selection && !this.userSelected) return;
      if (this.userSelected && this.selection) return;
      this.tracks = [];
      this.selection = this.noTracksSelection('player-exposes-no-alternative-audio-tracks');
      this.emitTracks();
      return;
    }

    this.tracks = this.normalizeTracks(rawTracks);

    if (!this.userSelected) {
      this.selection = applyAdAudioSelection(this.hls as unknown as HlsLikePlayer, {
        manifestAudioTracks: this.manifestAudio,
        sourceEvidence: this.sourceEvidence,
      });
    } else {
      const index = typeof this.hls.audioTrack === 'number' ? this.hls.audioTrack : null;
      this.selection = buildAudioSelection({
        tracks: this.tracks,
        selectedIndex: index,
        manifestAudioTracks: this.manifestAudio,
        sourceEvidence: this.sourceEvidence,
      });
    }
    this.emitTracks();
  }

  private emitTracks(): void {
    this.callbacks.onTracks(this.tracks, this.selection, this.activeTrackIndex);
  }

  private emitReady(): void {
    if (this.readyEmitted) return;
    this.readyEmitted = true;
    this.callbacks.onReady?.();
  }
}
