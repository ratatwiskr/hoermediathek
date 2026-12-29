# Spec 003: Audio player

## Goal

Provide reliable audio-first HLS playback on smartphones.

## Behavior

- Use hls.js for HLS playback.
- Hide or minimize the visual video surface while retaining audio playback.
- Select a separate AD audio track when available.
- Fall back to standard audio only with a clear UI status.
- Persist playback position.
- Support resume playback.
- Provide a sleep timer.
- Register media-session metadata and controls.

## Mobile acceptance criteria

- Playback works in portrait orientation.
- Controls have sufficiently large touch targets.
- Lock-screen and notification controls display title, artist/series, and playback controls where supported.
- Bluetooth headset controls work where supported.
- Playback resumes after an app restart.
- The UI clearly indicates whether the selected track is AD or standard audio.

## Fixture-backed technical criteria

- Stream resolution uses CORS-safe endpoints without stored tokens:
  - ZDF: Futura document endpoint, `formitaeten` classes `main`/`ot`/`ad`.
  - KiKA: ackley channel and `_next-api` assets endpoint.
  - MediathekViewWeb: `/api/query` and progressive fallback.
- When an AD audio track is present, hls.js selects it after `MANIFEST_PARSED` by track label (`Audiodeskription`, `Hörfilm`, ...) or by `CHARACTERISTICS="public.accessibility.describes-video"`, never by language alone.
- AD selection reports one of: `ad-selected`, `standard-fallback`, `no-audio-tracks`. The UI must show `standard-fallback` as standard audio.
- Standard-only fixtures must never produce `separate-hoerfilm`, `separate-ad-track`, or `ad-selected`.
- `npm test` covers AD status classification, MediathekViewWeb mapping, ZDF/KiKA parsing, HLS master parsing, and track selection with stored fixtures. Tests do not call live services.
- Manual phone verification from `CONTRIBUTING.md` remains required before a phone release is considered complete; it is not part of the offline gate.

## Implementation status (2026-12-29)

- `src/main.ts` and `src/app/playback.ts` implement hls.js playback with hidden video and a "Show video" toggle. The UI states that video data is still transmitted.
- Controls: play/pause, ±30 seconds, range seek, speed 0.8× to 1.5× in 0.1 steps, manual audio-track switching, sleep timer (15/30/45/60 minutes or end of episode, with a 20-second fade), resume of position and speed, and Media Session metadata/actions (`play`, `pause`, `seekbackward`, `seekforward`, `seekto`, `previoustrack`, `nexttrack`).
- `localStorage` stores playback positions, speed and the last public page metadata only; stream URLs are not persisted.
- Offline browser tests verify AD selection and playlist requests, standard-only streams, track switching, controls, sleep timer fade/stop, resume after reload, Media Session handlers, error messages, mobile layout/touch targets, focus and accessibility.
- Not covered by automation: real Android lock-screen, notification-shade, Bluetooth and background playback, and real-device audio output/content. Use the release checklist in `CONTRIBUTING.md`.
