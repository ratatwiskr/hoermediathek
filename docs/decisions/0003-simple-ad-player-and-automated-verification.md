# ADR 0003: Simple AD-first player, source-evidence labels, and automated verification

## Status

Accepted (2026-12-29). Keeps the stream-resolution strategy from ADR 0002 and the five status values from Spec 001. It rejects the mandatory human listening-test gate in `prototypes/goal-prompt.md`.

## Context

`prototypes/goal-prompt.md` and `prototypes/index.html` describe a single-file prototype. The prompt makes a human listening test ("Hörtest bestätigen", with two confirmations) the only path to a positive AD status. It also requires manual research for 10 ZDF and 10 KiKA candidates and a manual phone checklist as a hard gate.

The user wants a simple audio-description stream player. Streaming the video with hidden visuals is acceptable. The project should be developed by agents that can validate their own work without waiting for human feedback.

## Challenge to the prototype prompt

- **A mandatory human listening test blocks the product goal.** The player exists to play AD, not to ask the user to certify every stream. A simple player must select and start an AD track automatically.
- **The safety rule is about honesty, not about who confirms it.** The rule that matters is: never present standard audio as audio description, and show the basis of every AD label. Broadcaster metadata (ZDF `formitaeten.class = "ad"`, KiKA AD entry / `hasAdVideo`, HLS rendition label `Audiodeskription` or `CHARACTERISTICS="public.accessibility.describes-video"`) is evidence the source itself publishes. It can drive auto-selection when the UI says "AD track (source metadata)" and does not say "verified" or "listening-tested". ADR 0002 already treated this metadata as positive evidence.
- **Mandatory 10+10 manual research and manual listening tests do not fit an agentic loop.** Replace them with automated live probes, stored fixtures, schema checks, and browser tests. Keep a small human checklist only for behavior that software cannot verify: Android lock screen, Bluetooth buttons, and background audio.
- **The prototype's live path is incomplete.** It only plays an `.m3u8` URL from MediathekViewWeb or a manual URL. It has no ZDF Futura or KiKA assets resolution. The adapters in `src/core/` fill this gap and stay.
- **Demo mode and manual verification dialogs are not needed in the product.** Demo fixtures are for tests. The self-test button in the UI is replaced by a real test suite.

## Decision

1. **Simple MVP scope.** Search (MediathekViewWeb, AD-oriented terms) and pasted ZDF/KiKA URLs. Resolve via the existing adapters, play HLS with hls.js, and auto-select the AD rendition when source evidence exists. Controls: play/pause, ±30 s, seek, speed, track choice, resume, sleep timer, Media Session. Hidden video is allowed; a toggle can show it. The UI states that video data is still transmitted. Favorites, Hörreihen, export/import, CORS probe UI, and PWA install are deferred.
2. **Evidence field instead of a human gate.** `MediaItem` and the five `AdStatus` values stay unchanged. The playback result adds `adEvidence` with values: `source-ad-entry`, `source-ad-class`, `manifest-characteristic`, `manifest-label`, `user-listening-test`, `none`.
   - Positive evidence gives `separate-hoerfilm`, `separate-ad-track`, or `mixed-ad-track` as in ADR 0002, and selects the AD track by default.
   - No positive evidence gives `unverified`; the UI says "Standard audio — no AD track found in this stream". `not-ad` is not set automatically; it needs an explicit control method.
   - User confirmation is optional and never blocks playback. The UI shows the evidence source ("source: ZDF stream class", "source: manifest label"), not "verified".
   - AD is preferred by default. The user can switch to standard audio or another track at any time.
3. **Automated self-validation is part of every change.**
   - Offline `npm run verify` gate: typecheck, unit tests, fixture schema validation, secret scan, production build, and Playwright browser tests on local synthetic HLS streams and mocked broadcaster responses.
   - The browser tests run real hls.js in a headless browser and check: AD track is selected, the AD audio playlist is fetched, audio time advances, standard-only streams never show AD, controls and resume work, Media Session handlers are registered, error paths are honest, mobile touch targets are large enough, accessibility checks pass, and screenshots are captured for agent review.
   - Live smoke (`npm run test:live`, opt-in, not in default CI) hits real MediathekViewWeb, ZDF Futura, KiKA assets, and one real HLS stream to detect external drift. It stores only redacted results.
   - Manual Android checks remain only for OS-level behavior at release.
4. **Stack.** Vite + TypeScript, vanilla DOM, hls.js bundled from npm (no CDN), Vitest, Playwright. Port `src/core/` to TypeScript under the existing module boundaries and keep the fixture tests. No backend proxy or stored tokens.
5. **Prototype reuse.** Use `prototypes/index.html` as a UX and behavior reference. Do not ship it as-is. Drop demo-first search, the verification dialog, and the in-page self-test. Keep its mobile-first layout, accessibility basics, and honest labels.

## Consequences

- A user can open an item and hear the AD track without any certification step.
- AD labels are transparent about their source. If a broadcaster labels a track wrongly, the app shows the broadcaster's claim, not a human-verified claim.
- External endpoints can drift or fail (404 on old items, CORS, geo-blocking). Live smoke exposes drift; the player falls back to standard audio with a clear label.
- Android lock-screen, Bluetooth, and background playback stay unverified by CI and need a short manual check before release.

## Implementation note (2026-12-29)

- The MVP scope in this ADR is implemented in `index.html`, `src/main.ts`, `src/app/` and `src/core/`; the deferred items remain deferred.
- Clarification: title and URL text markers are hints only (Spec 004). MediathekViewWeb results stay `unverified` until a broadcaster adapter or manifest provides positive evidence. The UI shows the evidence source and never calls broadcaster metadata "verified" or "listening-tested".
- Live probing found that MediathekViewWeb `OPTIONS` has no CORS headers. The browser search uses a `text/plain;charset=UTF-8` simple POST, which the server accepts and answers with CORS `*` and JSON; no proxy or CORS bypass is involved.
- Browser tests run Playwright Firefox because Chromium could not launch in the development environment. CI installs `ffmpeg` and Playwright Firefox, then runs `npm run verify`. The live smoke is implemented in `scripts/live-smoke.mjs` and remains opt-in.
- The manual Android checklist is release-only and is not a gate for selecting, playing or displaying AD from source evidence.
