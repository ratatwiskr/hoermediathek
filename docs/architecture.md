# Architecture

## Layers

```text
UI (mobile-first, dark, text-only)
  ├── index.html + src/styles.css
  └── src/main.ts (search view, result rows, player view, controls, contextual messages)

Application services (src/app/)
  ├── adapters.ts       paged MVW search, ZDF/KiKA/direct HLS resolution, fallbacks
  ├── audio-choice.ts   AD-hinted variant order and adapter fallback on tap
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
  ├── merge.ts             duplicate merge key/rules, variant order, audio label
  ├── share-link.ts        share hash build/parse and page URL validation
  └── player.ts            attaches AD selection to an hls.js-like player

External systems
  ├── MediathekViewWeb API
  ├── ZDF Mediathek (Futura)
  ├── KiKA (ackley channel + assets API)
  └── Broadcaster HLS/MP4 CDNs
```

The UI calls application services and never calls a broadcaster API directly. `src/core/` stays deterministic and testable without a browser; hls.js is bundled from npm.

## Scope

Implemented: minimal dark text UI with one search field and one "Suchen" button, paged search (30 items per page, scroll loading plus "Mehr laden" fallback, page failure retry, end state, empty field no-op), duplicate merging across loaded pages, AD-hinted variant choice with adapter fallback, result rows as full-width buttons (title, series, length), tap-to-play with a large play button when autoplay is blocked, hidden-video HLS playback with auto AD selection, play/pause, ±30 s, position seek, collapsed sleep timer, background restore with resume on the search screen, contextual plain-language messages, Media Session handlers and share links with "Senden"/"Link kopieren" and broken-link recovery. ZDF and KiKA are always searched; source checkboxes, link input, explanation cards, "Show video", speed and the manual track list are not part of the screen. Automatic track selection stays in the core and is covered by unit tests; manual track switching remains in the core API.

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

1. Search MediathekViewWeb with ZDF and KiKA always selected, 30 items per page with `offset`, newest first. `hasMore` is based on the raw page size before source filtering. MVW results stay `unverified` as items. Loaded rows are grouped by `src/core/merge.ts` (series + normalized title, length within 60 s, matching episode when present); later pages add variants without moving existing rows. The result row shows title, series and length without hint chips.
2. Tapping a result orders its variants (AD hint first, then others, newest first) and resolves them through `src/app/audio-choice.ts` and `src/app/adapters.ts`: ZDF Futura, KiKA assets, or MVW progressive fallback. A hint is not evidence; a proven AD track wins, otherwise the first playable variant plays normal audio, and a failed variant tries the next one. ZDF/KiKA failures fall back only when an MVW stream URL exists. Plain-language errors appear in the tapped row.
3. Fetch and parse the HLS master with `src/core/hls-playlist.ts`; merge source `adStatus`/`adEvidence` with manifest evidence.
4. Load HLS in `src/app/playback.ts` with hls.js. On manifest parse, auto-select the AD rendition when evidence exists and emit readiness. The player then starts playback automatically; if the browser blocks it, the player shows a plain message and focuses the large play/pause button. The screen shows one simple audio line: "Audiodeskription", "Normalton" or "Audiodeskription nicht bestätigt" (AD-titled item without source evidence).
5. Persist resume positions, speed and the last public page metadata (`localStorage`; never stream URLs) and register Media Session metadata and handlers.
6. At start, restore the last public page in the background without leaving the search screen. Restore looks the title up in MediathekViewWeb to recover a fallback stream URL, keeps a stored KiKA title when channel metadata is missing, and stays silent while keeping the saved title if restore fails.
7. A share hash (`#play=<HTTPS zdf.de/kika.de page URL>&t=<seconds>&n=<title>`) takes precedence over restore: the app resolves the page URL, shows the title and "Ab m:ss abspielen", and starts playback on tap at the link position (which overrides any saved position). Invalid or expired links show one plain sentence and "Zur Suche". Share buttons use `navigator.share()` when available, otherwise clipboard copy, and are hidden when the item has no shareable page URL.

## Verification architecture

- **Unit tests** (`tests/unit/`, Vitest): fixture-backed core parsing, AD classification/selection, paging query/hasMore, duplicate merge and variant order, all four audio-choice steps, share hash build/parse and URL validation, adapter fallbacks/errors/timeouts, storage migration, sleep timer. Offline and deterministic.
- **Fixture checks** (`scripts/validate-fixtures.mjs`): JSON Schema validation for ZDF, KiKA channel/assets and MVW fixtures plus structural checks for HLS masters. Fixtures live in `fixtures/`.
- **Secret scan** (`scripts/scan-secrets.mjs`): rejects tokens, private URLs, credentials and personal absolute paths; ignores generated, fixture-HLS and artifact directories.
- **Browser tests** (`tests/e2e/`, Playwright Firefox): local Vite server (`scripts/e2e-server.mjs`), synthetic HLS with distinct audio tracks generated by `ffmpeg`, mocked broadcaster responses from fixtures, real hls.js playback, paging on scroll and "Mehr laden", page-failure retry, new-search cancellation, duplicate merge across pages, audio-variant AD choice, tap-to-play and blocked autoplay, request inspection, Media Session spy, background restore, share link in a second empty browser context, broken/expired links, contextual errors, mobile dark layout, 18 px text, 48 px touch targets, axe-core accessibility and focus. Screenshots go to gitignored `artifacts/`.
- **Live smoke** (`npm run test:live`, opt-in): verifies real MVW search (all unverified), ZDF Futura resolution and AD master, KiKA assets resolution with an explicit AD rendition and real KiKA AD HLS playback (AD playlist requested, time advances at least two seconds). Writes a redacted `artifacts/live-smoke-report.json`; not part of default CI.

## Hosting

The app is a static site. `vite build` emits `dist/` with relative asset URLs (`base: './'`), so the same build works at a domain root and under a GitHub Pages project subpath such as `/<repo>/`. The "CI and GitHub Pages" workflow (`.github/workflows/ci.yml`) runs `verify` first and then deploys only `dist/` on `main` (push or manual dispatch) through GitHub Actions Pages.

There is no server or proxy. The browser calls the verified HTTPS APIs directly; GitHub Pages HTTPS supplies the secure context for Media Session, and `localStorage` is scoped to the Pages origin. CORS headers, CDN rules and geo-blocking stay external limits. See ADR 0004 and Spec 005.

## Mobile playback

The app is built for one-handed phone use:

- Hidden video surface; no "Show video" control. Video data is still transmitted.
- Media Session metadata and `play`, `pause`, `seekbackward`, `seekforward`, `seekto`, `previoustrack`, `nexttrack` actions where the browser permits them.
- Tap-to-play, background restore with resume, collapsed sleep timer with fade, and contextual plain-language messages.
- Dark-only text layout, large touch targets (at least 48 px), body text at least 18 px, and a "‹ Suche" back button in the player.
- Static HTTPS hosting on GitHub Pages, with no backend or stored tokens.

Android lock-screen, notification, Bluetooth and background behavior, and real-device audio output, require the manual checklist in `CONTRIBUTING.md` before release.
