# ZDF research

## Initial findings

- ZDF provides audio description as a separate audio track for many programs.
- AD can be enabled through the player's audio/language settings.
- The current Mediathek architecture may expose document and stream metadata through newer API endpoints.

## Research questions

- Which ZDF document/player endpoints expose stream URLs and audio-track metadata?
- Are AD tracks represented as separate HLS audio rendition groups?
- Are there separate Hörfilmfassung entries in addition to AD audio tracks?
- Which CORS headers are returned for API and CDN requests?
- Are there stable identifiers for programs, episodes, and AD variants?

## Validation plan

Collect at least 10 representative ZDF examples:

- Children's series episode.
- Documentary.
- Feature film.
- Short-format program.
- Program with a separate Hörfilmfassung.
- Program with an in-stream AD audio track.
- Program with no AD.

For each example, record:

- Public URL.
- Document/player identifier.
- HLS manifest URL.
- Available audio tracks.
- AD flag or label.
- CORS response headers.
- Whether audio-only playback is possible.
- Manual listening result.
