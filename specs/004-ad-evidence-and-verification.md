# Spec 004: AD evidence and automated verification

## Goal

Define what an AD label means and how agents validate each change without human feedback.

## AD evidence acceptance criteria

- Every resolved stream and every audio-track selection carries an `adEvidence` value: `source-ad-entry`, `source-ad-class`, `manifest-characteristic`, `manifest-label`, `user-listening-test`, or `none`.
- `MediaItem` and the five `AdStatus` values from Spec 001 stay unchanged.
- A stream or entry with positive evidence selects its AD rendition by default. The UI labels it with the evidence source, for example "AD track: Audiodeskription (source: manifest label)". It never says "verified" or "listening-tested" unless a user listening test exists.
- A stream with no positive evidence plays standard audio and shows "Standard audio — no AD track found in this stream". Its status stays `unverified`. `not-ad` is only set with an explicit control method.
- Standard-only fixtures never produce `separate-hoerfilm`, `separate-ad-track`, `mixed-ad-track`, or an AD-selected result.
- Title text, language alone, or an unresolvable manifest never counts as AD evidence.
- User confirmation is optional. It never blocks selecting, playing, or displaying AD from source evidence.

## Self-validation gate

`npm run verify` runs offline and must pass before a change is complete:

1. TypeScript typecheck.
2. Unit tests with stored fixtures and mocked fetch/hls.js objects.
3. Fixture JSON Schema validation.
4. Secret and private-URL scan over changed files.
5. Production build.
6. Playwright browser tests against a local app server, local synthetic HLS, and mocked broadcaster responses.
7. Mobile viewport screenshots saved under `artifacts/` (gitignored) for agent inspection.

CI runs the same offline gate. It must not depend on live broadcaster services.

## Local browser test harness

- Generate a synthetic HLS fixture at test setup time with ffmpeg: a master playlist with separate audio renditions named `TV Ton`, `Audiodeskription`, and `Originalton`, each with distinct audio so the selected rendition is observable. The mock AD rendition can use `NAME="Audiodeskription"`; a second fixture uses `CHARACTERISTICS="public.accessibility.describes-video"`; a third fixture has standard audio only.
- Serve the app and fixtures from a local test server. Mock MediathekViewWeb, ZDF Futura, and KiKA responses with files from `fixtures/` through request interception. Record requested audio-playlist URLs so tests prove which rendition hls.js actually fetched.
- Verify with real hls.js in a headless browser:
  - Tapping a result resolves the stream and starts playback; if the browser blocks autoplay, the player shows a large play button. AD track is selected on manifest parse; the AD audio playlist and its segments are requested; `video.currentTime` advances while playing.
  - Standard-only master shows standard audio and never an AD label.
  - Searched ZDF and KiKA items resolve through mocked fixtures to the local synthetic masters; the audio-type line shows the evidence source.
  - Play/pause, ±30 s skip, position seek, and the collapsed sleep timer work; the timer fades and stops playback. "Show video", speed and the track list are absent from the screen.
  - Playback position persists and background restore resumes after reload while the app stays on the search screen. A restored KiKA title keeps its stored name; restore works with the MediathekViewWeb fallback stream; a failed restore stays silent and keeps the saved title.
  - Media Session metadata is set and the action handlers `play`, `pause`, `seekbackward`, `seekforward`, `seekto`, `previoustrack`, `nexttrack` are registered.
  - Error paths (search HTTP error, malformed JSON, timeout/abort on a result, 404 on old ZDF/KiKA item, blocked manifest) show plain-language German messages near the tapped control and fall back as documented.
  - No uncaught errors and no sensitive URL or token logging in the console.
  - At 360×800 and 412×915: dark-only text UI with no images, no horizontal overflow, touch targets are at least 48 px, body text is at least 18 px, the main play control is at least 72 px, axe-core reports no serious or critical violations, and keyboard focus is visible.
  - `prefers-reduced-motion` is applied and light/dark color schemes stay on the dark palette (Spec 006).
- If the headless browser cannot decode the broadcaster codec mix, use a codec-capable browser binary for the live smoke test and keep the offline tests on a codec that the headless browser supports.

## Live smoke tests

`npm run test:live` is opt-in and not part of the default CI gate. It uses real network access to check:

- MediathekViewWeb query returns results and maps to items with `unverified` unless resolved AD evidence exists.
- A current ZDF item resolves through Futura; a current KiKA item resolves through the assets endpoint.
- One real ZDF or KiKA HLS stream plays in the headless browser: the AD rendition is selected and fetched, and `video.currentTime` advances for at least two seconds.
- Output is a redacted JSON report (no stream URLs, tokens, cookies, or media content) written to `artifacts/`.

Failures due to offline network, geo-blocking, or external endpoint changes must fail clearly. They must not be reported as success.

## Implementation status (2026-12-30)

- `npm run verify` runs the full offline gate. Browser tests use Playwright Firefox because Chromium could not launch in the development environment; the synthetic HLS harness is generated with `ffmpeg` at test-server startup. Since the pasted-link input was removed from the minimal UI (Spec 006), browser tests mock the search adapter and point it at the local synthetic masters.
- `scripts/live-smoke.mjs` implements the opt-in live check using the new search/result/player selectors. It probes live MediathekViewWeb search (results all unverified), ZDF Futura resolution and AD master, KiKA assets resolution and an explicit AD rendition, then plays a real KiKA/ZDF HLS stream in headless Firefox. It records whether the AD track was selected, the AD playlist was requested, playback time advanced at least two seconds, and writes a redacted `artifacts/live-smoke-report.json`. It exits non-zero on any failure.
- The live smoke prefers a current KiKA AD entry whose master exposes an AD-labelled audio rendition, with a ZDF current-item fallback. On 2026-12-29 it passed against live endpoints. KiKA entries vary: some assets point to masters without an audio track list or with only neutral labels; the app does not claim a selected AD track in that case.
- MediathekViewWeb live search in the browser uses a `text/plain;charset=UTF-8` simple request to avoid the missing CORS headers on `OPTIONS` (verified 2026-12-29). It still receives JSON from the POST response.

## Limits of automated validation

- Tests can prove that an AD-marked rendition is selected and that audio data plays. They cannot prove that the audio content is intelligible or matches the AD claim. That claim rests on broadcaster metadata, shown as evidence, and optionally on a user listening confirmation.
- Android lock-screen controls, notification controls, Bluetooth buttons, background playback, and real-device audio output cannot be verified in headless CI. Keep a short manual checklist in `CONTRIBUTING.md` and run it only at release.
