# HörMediathek

Audio-first player and curated catalog for free audio-described content from German public media libraries, initially ZDF and KiKA.

## Goal

Make freely available, legally streamable content with audio description usable like a family-friendly audiobook or Hörspiel library — as a practical alternative to Tonies.

## Core principles

- **Mobile-first:** The smartphone is the primary device.
- **Audio-first:** Video is a technical transport format, not the primary interface.
- **AD transparency:** The app must distinguish between a separate Hörfilmfassung, a separate AD audio track, and unverified metadata.
- **Legal streaming:** Link to and stream public content; do not redistribute or permanently host media files.
- **Family-friendly:** Large touch targets, simple navigation, sleep timer, resume playback, and curated Hörreihen.

## MVP

1. Search MediathekViewWeb for AD-related terms.
2. Display a mobile-first result list with sender, duration, description, and AD status.
3. Play HLS content as audio-first media using hls.js.
4. Detect and prefer a separate audio-description audio track where available.
5. Save favorites, playback position, and simple playlists locally.
6. Provide a sleep timer and media-session controls.

## Non-goals

- No downloading or redistribution of copyrighted media.
- No circumvention of access restrictions, DRM, tokens, or regional controls.
- No permanent hosting of broadcaster media files.
- No claim that every item labelled "AD" provides a clean audio-only experience.

## Roadmap

See `docs/product-vision.md`, `docs/architecture.md`, and the GitHub issue tracker.

## Status

Experimental MVP. The first milestone is validating whether ZDF and KiKA provide reliably selectable audio-description tracks for a meaningful set of family-friendly programs.
