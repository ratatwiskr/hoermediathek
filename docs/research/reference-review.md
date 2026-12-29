# Reference project review

Reviewed on 2026-12-29 in `.hoermediathek_references` (gitignored, not part of the app). Live endpoint probes were done on the same date.

## Summary

| Reference | License | Useful for HörMediathek | Decision |
| --- | --- | --- | --- |
| `Kodi-Addon-ARDundZDF` | MIT | Shows ZDF Futura/ptmd stream extraction, `class: "ad"` audio tracks, KiKA ackley and `_next-api` endpoints, and HLS multi-audio handling. | Use as endpoint/format reference. Do not copy HTML scraping, HBBTV/DGS complexity, or tokens. |
| `MediathekArr` | MIT | Shows the MediathekViewWeb `/api/query` request body and result fields (`channel`, `topic`, `title`, `duration`, `url_video`, ...). | Use as request schema reference. Downloading/NZB/Sonarr logic is out of scope. |
| `mediathekviewweb` | GPL-3.0 | Source of the public API behavior: POST `/api/query`, same-field OR / different-field AND semantics, CORS `*`, `/api/channels`. | Use the public API as an external service. Do not copy GPL code. |
| `NewPipe` / `NewPipeExtractor` | GPL-3.0 | Concept of `AudioTrackType.DESCRIPTIVE` for modeling descriptive audio in a stream model. | Borrow the concept only. No ZDF/KiKA extractor exists there; do not copy GPL code. |
| `audio-stream` | MIT (package) | Captures raw audio from a browser `MediaStream` (microphone/peer connection). | Not relevant to HLS playback. Skip. |
| `ur-mediathek-downloader` | MIT | Downloads University of Regensburg mediathek content using login credentials. | Out of scope: authentication and downloading conflict with project boundaries. Skip. |

## Key technical takeaways

### Discovery

- `POST https://mediathekviewweb.de/api/query` with JSON:
  `queries`, `sortBy`, `sortOrder`, `future`, `offset`, `size`, optional `duration_min` / `duration_max`.
- The server ORs queries that share the same field set and ANDs different field sets. Send each AD term as its own `{ fields: ['topic', 'title'], query: term }` query to search `Audiodeskription`, `Hörfilm`, and `Hörfassung` as alternatives.
- Results give a `url_website` (broadcaster page) and progressive MP4 URLs (`url_video`, `url_video_low`, `url_video_hd`). They do not describe audio tracks.

### ZDF

- Browser-safe source: `https://zdf-prod-futura.zdf.de/mediathekV2/document/{canonical-id}` (CORS `*`, no token).
- The last path segment of a `zdf.de` video URL is the canonical ID (strip `.html`).
- `formitaeten` contains entries for HLS and MP4 with `class` `main`, `ot`, and `ad`. Prefer the `class: "ad"` HLS master URL when present.
- HLS masters expose audio renditions named `TV Ton`, `Originalton englisch`, `Audiodeskription`. The AD-specific master URL lists `Audiodeskription` first with `DEFAULT=YES`.
- The public HTML page embeds a token and has no CORS headers; do not fetch it from browser code.
- Older `zdf.de` entries may return 404 from Futura; use the MediathekViewWeb MP4 fallback if available.

### KiKA

- AD channel: `https://www.kika.de/ackley/v1/channels/videos-mit-hoerfassung-102?platform=kikade` (CORS `*`).
- Assets: `https://www.kika.de/_next-api/proxy/v1/videos/{id}/assets?platform=kikade` (CORS `*`).
- AD teasers have `videoDetails.videoType: "adContent"` and `hasAdVideo: true`.
- Assets include progressive MP4 files and an HLS `master.m3u8?audiotrack=...Audiodeskription...` URL. The HLS master lists `Audiodeskription` first and `TV Ton` second.
- Some MediathekViewWeb KiKA IDs return 404 on the assets endpoint; fall back to the MediathekViewWeb MP4 URL or show the item as unavailable.

### Playback

- Use hls.js and handle `MANIFEST_PARSED` to select the AD audio track explicitly.
- Do not rely only on `DEFAULT=YES`; parse the manifest and check `NAME`, `GROUP-ID`, and `CHARACTERISTICS` (`public.accessibility.describes-video`).
- Never claim AD when the player exposes no AD track. Return `standard-fallback` and show standard audio in the UI.
- HLS and MP4 CDNs responded with CORS headers in the probes, so no proxy is needed for the current MVP.

## Recommended next steps

1. **Keep the deterministic core as the gate.** Every new response shape gets a fixture and a unit test (`npm test`), with no live network in CI.
2. **Add the mobile-first web shell** with search and an hls.js player. Wire `MANIFEST_PARSED` to `attachAdTrackSelection` from `src/core/player.js` and render the resulting status (`ad-selected`, `standard-fallback`, `no-audio-tracks`).
3. **Add mobile playback features** from spec 003: Media Session metadata/controls, resume position, sleep timer, background playback where allowed, and large touch targets.
4. **Add an opt-in live smoke script** (for example `npm run smoke`) that checks Futura, KiKA, MediathekViewWeb, and one HLS manifest without becoming part of CI.
5. **Add a serverless proxy only if needed.** If CORS or endpoints change later, isolate it behind the same adapter interface.
6. **Verify on a real phone** using the manual checklist in `CONTRIBUTING.md`. No browser/device playback was verified in this increment.

## Test strategy

- Pure functions in `src/core/`: AD status classification, MediathekViewWeb query/response mapping, ZDF Futura parsing, KiKA channel/assets parsing, HLS master parsing, and AD track selection.
- Fixtures in `fixtures/` store trimmed, URL-redacted real responses and HLS manifests; synthetic fixtures are labeled in `fixtures/README.md`.
- `fetch` and hls.js are mocked in tests so results are deterministic and offline.
- Live probes remain documented research, not CI dependencies.
