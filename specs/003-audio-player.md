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
