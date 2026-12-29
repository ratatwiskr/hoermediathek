import type { MediaItem } from '../core/types.js';

export interface MediaSessionCallbacks {
  onPlay: () => void;
  onPause: () => void;
  onSkip: (deltaSeconds: number) => void;
  onSeek: (seconds: number) => void;
  onPrevious: () => void;
  onNext: () => void;
}

export interface MediaSessionController {
  updateMetadata(item: MediaItem | null): void;
  setPlaybackState(state: 'playing' | 'paused' | 'none'): void;
  updatePosition(video: HTMLVideoElement): void;
}

function hasMediaSession(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
}

export function createMediaSession(callbacks: MediaSessionCallbacks): MediaSessionController {
  if (hasMediaSession()) {
    const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // The browser does not support this action. Others still work.
      }
    };

    setHandler('play', () => callbacks.onPlay());
    setHandler('pause', () => callbacks.onPause());
    setHandler('seekbackward', (details) => {
      callbacks.onSkip(-(details?.seekOffset ?? 30));
    });
    setHandler('seekforward', (details) => {
      callbacks.onSkip(details?.seekOffset ?? 30);
    });
    setHandler('seekto', (details) => {
      if (typeof details?.seekTime === 'number') callbacks.onSeek(details.seekTime);
    });
    setHandler('previoustrack', () => callbacks.onPrevious());
    setHandler('nexttrack', () => callbacks.onNext());
  }

  return {
    updateMetadata(item) {
      if (!hasMediaSession() || typeof MediaMetadata === 'undefined') return;
      if (!item) {
        try {
          navigator.mediaSession.metadata = null;
        } catch {
          // Ignore metadata failures.
        }
        return;
      }
      const artist = item.series || item.source.toUpperCase();
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: item.title,
          artist,
          album: 'HörMediathek',
        });
      } catch {
        // Ignore metadata failures.
      }
    },

    setPlaybackState(state) {
      if (!hasMediaSession()) return;
      try {
        navigator.mediaSession.playbackState = state;
      } catch {
        // Ignore playback state failures.
      }
    },

    updatePosition(video) {
      if (!hasMediaSession()) return;
      const duration = video.duration;
      const position = video.currentTime;
      if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return;
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: video.playbackRate || 1,
          position: Math.min(duration, Math.max(0, position)),
        });
      } catch {
        // Ignore position state failures.
      }
    },
  };
}
