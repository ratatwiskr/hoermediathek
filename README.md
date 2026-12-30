# HörMediathek

A simple, mobile-first audio-description (AD) stream player for free, legally streamable content from German public media libraries, initially ZDF and KiKA.

## Current MVP

- Search MediathekViewWeb with the three AD terms (`Hörfassung`, `Audiodeskription`, `Hörfilm`) or a custom query, filtered to ZDF and KiKA. Results are kept `unverified` until a stream adapter resolves AD evidence.
- The minimal start screen has one search field and one "Suchen" button. ZDF and KiKA are always searched; there are no source checkboxes, link input or explanation cards. An empty field does nothing.
- Search pages 30 items at a time, newest first, with scroll loading and a visible "Mehr laden" fallback. A new search cancels the old request and resets paging. A failed page keeps loaded rows and can be retried.
- Result rows show title, series and length. The whole row is a button; tapping it resolves the best audio variant and starts playback. Duplicates for the same series/title, similar length (at most 60 s apart) and matching episode are merged; AD-hinted variants are tried first, newest first, but a title hint is never evidence. A failed variant tries the next one. If the browser blocks autoplay, the player shows a large play button.
- ZDF resolves through the Futura document endpoint, KiKA through the channel/assets endpoints, and old broadcaster items can fall back to the MediathekViewWeb progressive stream. The link-resolution functions remain available to search, restore and tests.
- Play HLS with hls.js. Video stays hidden and video data is still transmitted. "Show video", speed and the manual track list are not part of the minimal screen.
- Auto-select an AD rendition when the source provides positive evidence. The one-line audio label is "Audiodeskription", "Normalton" or "Audiodeskription nicht bestätigt" (AD-titled item without source evidence). The evidence value remains in app state and the label tooltip.
- Tap-to-play, play/pause, ±30 seconds, position bar, collapsed sleep timer (15/30/45/60 minutes or end of episode, with a 20-second fade), background restore with resume on the search screen, and Media Session controls.
- Share a link with `#play=<HTTPS zdf.de/kika.de page URL>&t=<seconds>&n=<title>`: "Senden" uses `navigator.share()`, otherwise "Link kopieren". The button is hidden when the item has no shareable page URL. Opening the link shows the title and "Ab m:ss abspielen"; playback starts on tap at the link position, which wins over a locally saved position. Broken or expired links show one sentence and "Zur Suche".
- Text-only dark UI with large touch targets, 18 px body text and reduced-motion support.

Deferred for now: favorites, Hörreihen, playlists, a browsable catalog, accounts, PWA install, export/import and any backend proxy. See ADR 0003.

## Honest AD labels

- The five AD statuses from Spec 001 stay unchanged. Playback results add an `adEvidence` value: `source-ad-entry`, `source-ad-class`, `manifest-characteristic`, `manifest-label`, `user-listening-test`, or `none`.
- Title text, URL markers and language alone are hints, never AD evidence (Spec 004).
- A stream with no positive evidence stays `unverified`. The one-line audio label shows "Audiodeskription" only with positive evidence, "Normalton" for standard audio, or "Audiodeskription nicht bestätigt" for an AD-titled item without source evidence. The evidence value stays in app state and the label tooltip.
- The UI never says "verified" or "tested" unless a user listening confirmation exists.

## Development

Requirements: Node.js 22 or newer, npm, and `ffmpeg` on the PATH for the synthetic HLS browser fixtures.

```bash
npm install
npm run browsers   # installs Playwright Firefox into .playwright-browsers/
npm run verify     # offline gate: typecheck, unit tests, fixtures, secret scan, build, browser tests
npm run dev        # local app development server
```

The browser tests run Playwright Firefox against a local Vite server, mocked broadcaster responses from `fixtures/`, and synthetic HLS streams generated with `ffmpeg`. The test server is `scripts/e2e-server.mjs`; screenshots are written to the gitignored `artifacts/` directory. Chromium could not start in the current development environment, so Firefox is the browser used by the test harness.

Optional live drift check (real network, not part of the default CI gate):

```bash
npm run test:live
```

It probes MediathekViewWeb, ZDF Futura, KiKA assets and one real KiKA/ZDF HLS stream, then writes a redacted report to `artifacts/live-smoke-report.json`. It fails when the network, geo-blocking or an endpoint change prevents validation.

## Deployment (GitHub Pages)

The app is static and builds to `dist/` with relative asset URLs. The workflow "CI and GitHub Pages" (`.github/workflows/ci.yml`) runs the same checks on pushes and pull requests. On `main`, after the checks pass, a deploy job publishes `dist/` to GitHub Pages; it can also be started with a manual workflow run.

One-time setup on GitHub:

1. Open repository Settings → Pages → Build and deployment.
2. Set Source to **GitHub Actions**.
3. Run the "CI and GitHub Pages" workflow on `main`, or push a commit to `main`.
4. Open the Pages URL shown by the workflow. For a project site it has the form `https://<your-user>.github.io/hoermediathek/`.

No backend or proxy is used: the browser calls MediathekViewWeb, ZDF and KiKA directly over HTTPS, and GitHub Pages provides HTTPS for Media Session. If Pages is not enabled yet, the deploy job fails while the verify job still reports whether the app checks pass. A custom domain also works because the built asset URLs are relative.

## Current limits

- Browser tests prove that hls.js selects and fetches an AD-playlist rendition and that playback time advances. They cannot prove that the audio content is intelligible AD; that rests on broadcaster metadata shown as evidence.
- Real Android lock-screen, notification, Bluetooth and background-playback behavior, and audible output on a phone, still need the manual release checklist in `CONTRIBUTING.md`.
- Broadcaster endpoints can change or return 404/geo-blocked responses. The app shows plain-language German messages and only uses documented fallbacks.
- Manual track switching and speed controls are not on the minimal player screen. The pasted-link input is not shown; shared links use the hash format described above.
- Live smoke runs from localhost, not from the deployed GitHub Pages origin. Check search and playback once from the deployed site with real content; CORS and geo rules still apply.
- No media is downloaded, redistributed, stored or hosted by this project.

## Documentation

- `docs/product-vision.md` — product direction and longer-term ideas.
- `docs/architecture.md` — current layers, adapters, playback flow and verification architecture.
- `docs/decisions/0003-simple-ad-player-and-automated-verification.md` — MVP scope and evidence-based verification decision.
- `docs/decisions/0004-github-pages-static-hosting.md` — static GitHub Pages hosting decision.
- `docs/decisions/0005-minimal-dark-ui-and-restore.md` — minimal dark UI, tap-to-play and background restore decision.
- `docs/decisions/0006-search-paging-merge-share.md` — search paging, duplicate merging, audio choice and share-link decision.
- `specs/004-ad-evidence-and-verification.md` — AD evidence rules, local browser harness and live smoke contract.
- `specs/005-static-hosting.md` — GitHub Pages deployment acceptance criteria.
- `specs/006-minimal-dark-ui.md` — minimal dark UI and session 1/2 acceptance criteria.
- `specs/007-search-merge-share.md` — session 3/4/5 acceptance criteria.
- `docs/research/zdf.md`, `docs/research/kika.md`, `docs/research/mediathekview.md` — verified endpoint findings and limitations.
- `fixtures/README.md` — fixture layout, redaction rules and schema validation.

## Status

Experimental MVP. Offline browser tests and the opt-in live smoke cover the implemented search, resolution, tap-to-play, background restore, playback and controls. Phone release checks remain.
