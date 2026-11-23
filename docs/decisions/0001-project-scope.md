# ADR 0001: Project scope

## Status

Accepted

## Context

The project aims to make freely available, audio-described content from German public media libraries usable as a mobile, audio-first Hörspiel experience.

## Decision

The initial scope is:

- ZDF and KiKA as first-class sources.
- MediathekViewWeb as a discovery/search layer.
- Mobile-first web UI deployed through GitHub Pages.
- HLS playback through hls.js.
- Local favorites, playback progress, and playlists.
- Explicit AD verification and status labels.

## Consequences

- The app will initially prioritize a small, reliable catalog over broad coverage.
- A serverless adapter/proxy may be added if CORS or API stability requires it.
- Media files will not be hosted or redistributed by this project.
- Broadcaster API changes may require adapter updates.
