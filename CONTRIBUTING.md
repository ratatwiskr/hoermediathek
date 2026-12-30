# Contributing

## Workflow

- Work in small, independently reviewable changes.
- Read the relevant spec in `specs/` first. Update the spec/acceptance criteria for behavior changes.
- Create or update an ADR in `docs/decisions/` before changing architecture, data contracts, external integrations, or playback strategy.
- Keep external-media integration isolated in adapters; do not call broadcaster APIs from UI components.
- Add or update fixtures for new external response shapes or HLS manifest patterns, and update JSON schemas.
- Respect AD evidence rules in Spec 004: title text, language alone and URL markers are never AD evidence. Mark evidence explicitly and never present standard audio as audio description.
- Never commit secrets, tokens, cookies, personal absolute paths, stream URLs with credentials, or broadcaster media files.
- Update `README.md`, `docs/architecture.md`, research notes and the manual checklist when behavior changes.

## Local checks

```bash
npm install
npm run browsers   # Playwright Firefox into .playwright-browsers/
npm run verify     # typecheck, unit tests, fixtures, secret scan, build, browser tests
```

`npm run verify` is the offline gate and must pass before a change is complete. It needs `ffmpeg` for synthetic HLS test media. Browser tests use Playwright Firefox; screenshots and reports in `artifacts/` are gitignored.

Optional real-network drift check:

```bash
npm run test:live
```

This is opt-in, not in default CI. It writes a redacted report to `artifacts/live-smoke-report.json`; inspect the report and never commit it. Failures due to network, geo-blocking or external endpoint changes must fail clearly.

## Deployment

- The "CI and GitHub Pages" workflow (`.github/workflows/ci.yml`) deploys `dist/` to GitHub Pages after `verify` passes on `main`. A manual workflow run also deploys from `main`.
- One-time repository setup: Settings → Pages → Build and deployment → Source: **GitHub Actions**.
- Only `dist/` is uploaded. Do not add credentials, tokens or server-side code. Any proxy would need a new ADR and is not part of this app.
- Before a release, check search and playback once from the deployed Pages URL with real content; the opt-in live smoke runs from localhost.

## Legal and ethical boundaries

This project streams or links to publicly available content. It must not:

- Host, redistribute, or permanently cache broadcaster media files.
- Bypass access restrictions, authentication, DRM, tokens, or regional controls.
- Misrepresent standard audio as audio description.
- Encourage unauthorized downloading or redistribution.

## Test harness notes

- `tests/e2e/` mocks MediathekViewWeb, ZDF Futura and KiKA responses through Playwright routes using `fixtures/`. Because the minimal UI has no link input, tests resolve ZDF/KiKA search results against the local synthetic masters; share-link tests open the hash directly and paging tests split a fixture across two pages by request offset.
- `scripts/e2e-server.mjs` generates synthetic HLS with `ffmpeg` and serves it under `/__hls/` on the local Vite server.
- Tests use hls.js in real Firefox, inspect requested audio-playlist paths, check paging on scroll and "Mehr laden", page-failure retry and new-search cancellation, duplicate merging across pages, audio-variant choice, tap-to-play and blocked autoplay, background restore, share links in a second empty browser context, broken/expired links, plain-language contextual errors, and check the dark mobile layout at 360×800 and 412×915 (18 px body text, 48 px touch targets, axe and focus).
- `window.__HM_TEST__` is available only in development for timeout, sleep-timer, search-state and direct-URL hooks; production builds exclude it.

## Manual release checklist (Android phone)

`npm run verify` cannot check OS-level behavior. Before a release or after player/UI changes, check on at least one Android phone with real network and real broadcaster content:

- [ ] Open the app in the phone browser: it opens on the dark search screen with one search field and one "Suchen" button, no images and no horizontal scroll.
- [ ] Tap a search result: playback starts. If the browser blocks autoplay, a large play button is shown and focused; tapping it starts playback.
- [ ] Reload while playing: the app stays on the search screen, shows no error, and the last title is restored in the background with its position.
- [ ] Play a real AD stream: the one-line audio type matches the evidence shown, and audio is audible. Standard-only or unverified streams never show an AD label.
- [ ] The player shows title, "‹ Suche", large play/pause, −30 s, +30 s, position bar, collapsed sleep timer and the audio-type line. "Show video", speed and the track list are absent.
- [ ] Playback continues when the screen is locked, where the browser/OS permits it.
- [ ] Lock-screen and notification shade controls show title/metadata and play/pause/skip work.
- [ ] Bluetooth/headset play, pause and skip controls work.
- [ ] Background playback continues after switching apps, where permitted.
- [ ] Sleep timer fades audio and stops playback; end-of-episode stops at the end.
- [ ] Errors are plain German sentences near the tapped control, for example "Das geht gerade nicht. Bitte nochmal versuchen."
- [ ] Search loads more rows on scroll and with "Mehr laden"; an empty field does nothing; a new search resets the list; a failed page keeps loaded rows and can be retried.
- [ ] Duplicate AD/standard entries for the same episode appear as one row; tapping it plays the proven AD variant when available, otherwise standard audio without a dialog. The audio line shows "Audiodeskription", "Normalton" or "Audiodeskription nicht bestätigt".
- [ ] The player offers "Senden" (or "Link kopieren") when the item has a zdf.de/kika.de page URL. Send the link to a messenger and open it on a second phone or a private browser window: the title and "Ab m:ss abspielen" appear, tapping starts at that position, and the link position wins over an old saved position. A broken or expired link shows one sentence and "Zur Suche".
- [ ] Portrait and landscape layouts have no horizontal overflow; controls remain reachable; body text is at least 18 px.
- [ ] Standard-only or unverified streams never show an AD track label.

Record the device, browser version, item tested and any failures in the pull request.
