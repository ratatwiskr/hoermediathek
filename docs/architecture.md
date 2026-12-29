# Architecture

## Layers

```text
UI (mobile-first)
  ├── index.html + src/styles.css
  └── src/main.ts (search view, player view, controls, status messages)

Application services (src/app/)
  ├── adapters.ts       MVW search, ZDF/KiKA/direct HLS resolution, fallbacks
  ├── playback.ts       hls.js wrapper, audio-track selection, errors
  ├── storage.ts        local positions, speed, last public page metadata
  ├── sleep-timer.ts    timer, fade-out, end-of-episode stop
  └── media-session.ts  metadata, playback state, action handlers

Domain core (src/core/, browser-safe TypeScript with no runtime dependencies)
  ├── types.ts             MediaItem, AdStatus, AdEvidence, PlaybackPlan, ...
  ├── ad-status.ts         statuses, evidence labels, hint/class rules
  ├── mediathekview.ts     /api/query body and result mapping
  ├── zdf.ts               Futura document ID and formitaeten parsing
  ├── kika.ts              channel, assets and playback resolution
  ├── hls-playlist.ts      HLS attributes, audio rendition parsing, AD selection
  └── player.ts            attaches AD selection to an hls.js-like player

External systems
  ├── MediathekViewWeb API
  ├── ZDF Mediathek (Futura)
  ├── KiKA (ackley channel + assets API)
  └── Broadcaster HLS/MP4 CDNs
```

The UI calls application services and never calls a broadcaster API directly. `src/core/` stays deterministic and testable without a browser; hls.js is bundled from npm.

## Scope

Implemented: MediathekViewWeb search, pasted ZDF/KiKA/`.m3u8` resolution, hidden-video HLS playback with auto AD selection, manual track switching, play/pause, ±30 s, seek, speed 0.8-1.5×, resume, sleep timer and Media Session handlers.

Deferred: favorites, Hörreihen, playlists, curated catalog views, child mode, export/import, PWA install and any backend proxy. The layering leaves room for these without adding direct API calls to the UI.

## AD evidence model

- `MediaItem.adStatus` keeps the five values: `separate-hoerfilm`, `separate-ad-track`, `mixed-ad-track`, `unverified`, `not-ad`.
- `PlaybackPlan` and `AdSelection` carry `adEvidence`: `source-ad-entry`, `source-ad-class`, `manifest-characteristic`, `manifest-label`, `user-listening-test`, `none`.
- AD selection precedence: source AD entry > ZDF `class: "ad"` > HLS `CHARACTERISTICS="public.accessibility.describes-video"` > AD audio label (`Audiodeskription`, `Hörfilm`, ...). Language alone and title/URL text are never evidence.
- With no positive evidence, the stream plays standard audio and stays `unverified`; the UI says "Standard audio — no AD track found in this stream" for a standard-only track list, or "AD not verified — this stream has no track list" for a progressive/single-track stream.
- Evidence sources are shown in the UI as "source: ...". "verified" and "listening-tested" are reserved for an explicit user listening confirmation, which is optional and never blocks playback.

## Verified adapter endpoints (2026-12-29)

- **MediathekViewWeb:** `POST https://mediathekviewweb.de/api/query`, JSON body, CORS `Access-Control-Allow-Origin: *`. Send `Content-Type: text/plain;charset=UTF-8` so the browser makes a CORS simple request: the server's `OPTIONS` response has no CORS headers, while the POST still returns JSON. Discovery and progressive fallback only.
- **ZDF:** `GET https://zdf-prod-futura.zdf.de/mediathekV2/document/{canonical-id}` (CORS `*`, no token). Provides metadata and `formitaeten` with `class` `main`/`ot`/`ad`, HLS and MP4 URLs. Old items can return 404.
- **KiKA:** `GET https://www.kika.de/ackley/v1/channels/videos-mit-hoerfassung-102?platform=kikade` and `GET https://www.kika.de/_next-api/proxy/v1/videos/{id}/assets?platform=kikade` (CORS `*`, no token). Some entries 404; some AD entries delegate to CDN masters with no AD-labelled audio rendition or no audio track list. The app only claims a selected AD track when manifest evidence exists.

See `docs/research/zdf.md`, `docs/research/kika.md`, `docs/research/mediathekview.md` and ADR 0002/0003.

## Playback flow

1. Search MediathekViewWeb or accept a pasted link. MVW results stay `unverified` as items; title/URL markers are shown only as a hint chip.
2. Resolve a playback plan through `src/app/adapters.ts`: ZDF Futura, KiKA assets, direct HLS, or MVW progressive fallback. ZDF/KiKA failures fall back only when an MVW stream URL exists.
3. Fetch and parse the HLS master with `src/core/hls-playlist.ts`; merge source `adStatus`/`adEvidence` with manifest evidence.
4. Load HLS in `src/app/playback.ts` with hls.js. On manifest parse, auto-select the AD rendition when evidence exists; otherwise play standard audio. Manual track selection switches hls.js audio tracks and updates the evidence shown.
5. Persist resume positions, speed and the last public page metadata (`localStorage`; never stream URLs) and register Media Session metadata and handlers.

## Verification architecture

- **Unit tests** (`tests/unit/`, Vitest): fixture-backed core parsing, AD classification/selection, adapter fallbacks/errors/timeouts, storage migration, sleep timer. Offline and deterministic.
- **Fixture checks** (`scripts/validate-fixtures.mjs`): JSON Schema validation for ZDF, KiKA channel/assets and MVW fixtures plus structural checks for HLS masters. Fixtures live in `fixtures/`.
- **Secret scan** (`scripts/scan-secrets.mjs`): rejects tokens, private URLs, credentials and personal absolute paths; ignores generated, fixture-HLS and artifact directories.
- **Browser tests** (`tests/e2e/`, Playwright Firefox): local Vite server (`scripts/e2e-server.mjs`), synthetic HLS with distinct audio tracks generated by `ffmpeg`, mocked broadcaster responses from fixtures, real hls.js playback, request inspection, Media Session spy, resume, errors, mobile layout/touch targets, axe-core accessibility, focus and color schemes. Screenshots go to gitignored `artifacts/`.
- **Live smoke** (`npm run test:live`, opt-in): verifies real MVW search (all unverified), ZDF Futura resolution and AD master, KiKA assets resolution with an explicit AD rendition and real KiKA AD HLS playback (AD playlist requested, time advances at least two seconds). Writes a redacted `artifacts/live-smoke-report.json`; not part of default CI.

## Hosting

The app is a static site. `vite build` emits `dist/` with relative asset URLs (`base: './'`), so the same build works at a domain root and under a GitHub Pages project subpath such as `/<repo>/`. The "CI and GitHub Pages" workflow (`.github/workflows/ci.yml`) runs `verify` first and then deploys only `dist/` on `main` (push or manual dispatch) through GitHub Actions Pages.

There is no server or proxy. The browser calls the verified HTTPS APIs directly; GitHub Pages HTTPS supplies the secure context for Media Session, and `localStorage` is scoped to the Pages origin. CORS headers, CDN rules and geo-blocking stay external limits. See ADR 0004 and Spec 005.

## Mobile playback

The app is built for one-handed phone use:

- Hidden video surface with optional "Show video" toggle and a notice that video data is still transmitted.
- Media Session metadata and `play`, `pause`, `seekbackward`, `seekforward`, `seekto`, `previoustrack`, `nexttrack` actions where the browser permits them.
- Resume playback, sleep timer with fade, and speed persistence.
- Large touch targets and bottom navigation.
- Static HTTPS hosting on GitHub Pages, with no backend or stored tokens.

Android lock-screen, notification, Bluetooth and background behavior, and real-device audio output, require the manual checklist in `CONTRIBUTING.md` before release.
