# HörMediathek

A simple, mobile-first audio-description (AD) stream player for free, legally streamable content from German public media libraries, initially ZDF and KiKA.

## Current MVP

- Search MediathekViewWeb with the three AD terms (`Hörfassung`, `Audiodeskription`, `Hörfilm`) or a custom query, filtered to ZDF and KiKA. Results are kept `unverified` until a stream adapter resolves AD evidence.
- Paste a public ZDF page, KiKA page, or HLS `.m3u8` link. ZDF resolves through the Futura document endpoint, KiKA through the channel/assets endpoints, and old broadcaster items can fall back to the MediathekViewWeb progressive stream.
- Play HLS with hls.js. Video is hidden by default with a "Show video" toggle; video data is still transmitted.
- Auto-select an AD rendition when the source provides positive evidence. The UI shows the evidence source, for example "AD track: Audiodeskription (source: HLS manifest audio label)".
- Play/pause, ±30 seconds, seek, speed from 0.8× to 1.5×, manual audio-track switching, resume from the last position, a sleep timer (15/30/45/60 minutes or end of episode, with a 20-second fade), and Media Session controls.
- Mobile-first layout with a bottom navigation bar, large touch targets, light/dark color schemes and reduced-motion support.

Deferred for now: favorites, Hörreihen, playlists, a browsable catalog, accounts, PWA install, export/import and any backend proxy. See ADR 0003.

## Honest AD labels

- The five AD statuses from Spec 001 stay unchanged. Playback results add an `adEvidence` value: `source-ad-entry`, `source-ad-class`, `manifest-characteristic`, `manifest-label`, `user-listening-test`, or `none`.
- Title text, URL markers and language alone are hints, never AD evidence (Spec 004).
- A stream with no positive evidence stays `unverified`. Standard-only HLS shows "Standard audio — no AD track found in this stream"; progressive streams with no track list show "AD not verified — this stream has no track list".
- The UI never says "verified" or "listening-tested" unless a user listening confirmation exists.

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
- Broadcaster endpoints can change or return 404/geo-blocked responses. The app shows specific errors and only uses documented fallbacks.
- Live smoke runs from localhost, not from the deployed GitHub Pages origin. Check search and playback once from the deployed site with real content; CORS and geo rules still apply.
- No media is downloaded, redistributed, stored or hosted by this project.

## Documentation

- `docs/product-vision.md` — product direction and longer-term ideas.
- `docs/architecture.md` — current layers, adapters, playback flow and verification architecture.
- `docs/decisions/0003-simple-ad-player-and-automated-verification.md` — MVP scope and evidence-based verification decision.
- `docs/decisions/0004-github-pages-static-hosting.md` — static GitHub Pages hosting decision.
- `specs/004-ad-evidence-and-verification.md` — AD evidence rules, local browser harness and live smoke contract.
- `specs/005-static-hosting.md` — GitHub Pages deployment acceptance criteria.
- `docs/research/zdf.md`, `docs/research/kika.md`, `docs/research/mediathekview.md` — verified endpoint findings and limitations.
- `fixtures/README.md` — fixture layout, redaction rules and schema validation.

## Status

Experimental MVP. Offline browser tests and the opt-in live smoke cover the implemented search, resolution, playback and controls. Phone release checks remain.
