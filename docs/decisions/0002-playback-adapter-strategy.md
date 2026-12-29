# ADR 0002: Playback adapter strategy and deterministic verification

## Status

Accepted for the deterministic core. Browser and device playback verification is pending.

## Context

The project has specs and research notes but no working player yet. Stream extraction for ZDF and KiKA is the main risk: endpoints change, CORS can block browser requests, and audio description is represented differently by each source. The reference projects in `.hoermediathek_references` were reviewed, and the relevant endpoints were probed on 2026-12-29.

## Findings

- **MediathekViewWeb** (`https://mediathekviewweb.de/api/query`) accepts JSON via POST and returns `Access-Control-Allow-Origin: *`. Results contain `channel`, `topic`, `title`, `description`, `duration`, `url_website`, `url_video`, `url_video_low`, `url_video_hd`, and `url_subtitle`.
- **ZDF** exposes the Futura document endpoint `https://zdf-prod-futura.zdf.de/mediathekV2/document/{canonical-id}` with CORS `*` and no token. Its `document.formitaeten` entries carry `class` values `main`, `ot`, and `ad`, including HLS master URLs whose `audiotrack` query parameter selects the AD rendition. The public ZDF HTML page embeds a token but does not send CORS headers for browsers, so HTML scraping is not a browser-safe adapter.
- **KiKA** exposes `https://www.kika.de/ackley/v1/channels/videos-mit-hoerfassung-102?platform=kikade` and `https://www.kika.de/_next-api/proxy/v1/videos/{id}/assets?platform=kikade`, both with CORS `*` and no token. AD channel teasers carry `videoDetails.videoType: "adContent"` and `videoDetails.hasAdVideo: true`. Assets include progressive MP4 files and one HLS master URL.
- **HLS manifests** from both ZDF and KiKA list alternative audio tracks with `#EXT-X-MEDIA:TYPE=AUDIO`. The AD rendition is named `Audiodeskription` in the observed manifests. For ZDF `class: "ad"` URLs it is first and `DEFAULT=YES`; for KiKA AD masters it is also first and `DEFAULT=YES`. The RFC 8216 characteristic `public.accessibility.describes-video` is not present in the observed manifests, so detection must check both `NAME`/`GROUP-ID` labels and `CHARACTERISTICS`.
- **Media CDNs** (ZDF/KiKA HLS and MP4) returned `Access-Control-Allow-Origin` for a cross-origin request in the probes. No proxy is required for the observed endpoints.
- **Old entries:** some older MediathekViewWeb ZDF items return 404 on the Futura endpoint, and some KiKA IDs from MediathekViewWeb return 404 on the assets endpoint. The progressive `url_video` from MediathekViewWeb is a fallback when it exists.

## Decision

1. Use **MediathekViewWeb `/api/query`** for discovery. Send each AD search term as a query with fields `topic,title` (same-field queries are OR-ed by the server) and channels as separate `channel` queries (AND-ed with the term group).
2. Resolve streams through small browser-side adapters:
   - ZDF URL -> Futura document ID -> Futura document -> `formitaeten`.
   - KiKA URL -> video ID -> assets endpoint; use the HLS asset first, progressive MP4 as fallback.
   - MediathekViewWeb `url_video` as the last-resort progressive fallback.
3. Prefer AD when the source exposes it:
   - ZDF: prefer `class: "ad"` HLS when present.
   - KiKA: use the HLS master and select the audio-description rendition after `MANIFEST_PARSED`.
   - In hls.js, match audio tracks by `NAME`/label (`Audiodeskription`, `Hörfilm`, etc.) or `CHARACTERISTICS="public.accessibility.describes-video"`. Never infer AD from language alone.
4. After `MANIFEST_PARSED`, report one of `ad-selected`, `standard-fallback`, or `no-audio-tracks`. Standard fallback must be shown as standard audio, never as verified AD.
5. Keep AD status conservative: positive evidence is a separate AD entry (`separate-hoerfilm`), a `class: "ad"` / AD rendition (`separate-ad-track`), or explicit mixed-AD metadata (`mixed-ad-track`). Anything else stays `unverified`.
6. Do not add a self-hosted proxy or store broadcaster tokens for the MVP. Revisit if CORS or endpoints change.
7. Test the core deterministically in Node with stored fixtures and mocked `fetch`/hls.js objects. CI must not depend on live broadcaster services.

## Consequences

- The extraction and selection logic is testable without a browser or network and matches the browser's CORS constraints.
- Old or missing Futura/KiKA entries degrade to the MediathekViewWeb MP4 fallback, or to `unavailable`; they must not be shown as playable AD.
- Geo-blocking (`geoLocation: "de"` / `"dach"`) and broadcaster API changes remain external risks.
- A real hls.js UI, Media Session controls, lock-screen behavior, and phone verification are still required before calling playback complete.
