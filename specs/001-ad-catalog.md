# Spec 001: AD catalog

## Goal

Provide a normalized catalog model that can represent programs, episodes, streams, and audio-description availability.

## Data model

```ts
type AdStatus =
  | 'separate-hoerfilm'
  | 'separate-ad-track'
  | 'mixed-ad-track'
  | 'unverified'
  | 'not-ad';

interface MediaItem {
  id: string;
  source: 'zdf' | 'kika' | 'mediathekview';
  title: string;
  series?: string;
  episode?: string;
  description?: string;
  durationSeconds?: number;
  ageRating?: string;
  publicUrl: string;
  streamUrl?: string;
  adStatus: AdStatus;
  audioTracks?: AudioTrack[];
  lastVerifiedAt?: string;
}

interface AudioTrack {
  id: string;
  language?: string;
  label?: string;
  isAudioDescription?: boolean;
  channels?: number;
  codec?: string;
  isDefault?: boolean;
}
```

## Acceptance criteria

- A media item can represent a separate Hörfilmfassung.
- A media item can represent a separate AD audio track.
- A media item can represent AD mixed into a video stream.
- Unknown or unverified AD information must be stored as `unverified`.
- The UI must never display standard audio as verified AD.
