# Spec 007: Search paging, duplicate merge, audio choice and share links

## Goal

Deliver issue #9 sessions 3, 4 and 5 on top of the minimal dark UI: paged search, conservative duplicate merging, evidence-based audio choice and a serverless share link.

## Acceptance criteria

### Session 3: Search with paging

- [x] Fetch 30 items per page using `offset`, newest first.
- [x] Load the next page on scroll, plus a visible "Mehr laden" button as fallback.
- [x] "More available" means the server returned a full page, counted before client-side filtering.
- [x] Loading more never jumps or reorders rows already shown.
- [x] A new search cancels the old one and resets paging.
- [x] States: searching, nothing found, end of results, page failed (retry keeps loaded rows).
- [x] An empty search field does nothing.

### Session 4: Merge duplicates and choose audio

- [x] Pure merge function in `src/core/` over all loaded pages.
- [x] Key: series plus title, lower-cased, with AD markers removed ("Hörfassung: X", "X (Hörfassung)", same for Audiodeskription and Hörfilm).
- [x] Merge only if lengths differ by at most 60 s and episode numbers, where present, match.
- [x] If unsure, do not merge. A duplicate row is better than a wrong episode.
- [x] A later page may add a variant to a row already shown. The row keeps its place.
- [x] On tap: variants with an AD hint first, then the others, newest first.
- [x] Resolve through the adapter. A hint is not evidence.
- [x] If an AD track is proven, select it. Otherwise play normal audio. No questions or dialog.
- [x] If a variant fails, try the next one.
- [x] Player line: "Audiodeskription", "Normalton", or "Audiodeskription nicht bestätigt" (AD-titled item without source evidence).
- [x] Fixtures for both title patterns, different lengths, different episodes and a split across pages.
- [x] Real title patterns collected with a live query and missing ones added as fixtures.
- [x] Tests for all four audio-choice steps.

### Session 5: Share with the other parent

- [x] Link format `…/hoermediathek/#play=<encoded ZDF or KiKA page URL>&t=<seconds>&n=<title>`, no server or account.
- [x] "Senden" button uses `navigator.share()`, otherwise "Link kopieren".
- [x] Opening the link shows the title and "Ab 6:12 abspielen". Playback starts on tap.
- [x] The link position wins over the locally saved one.
- [x] Accept only HTTPS `zdf.de` and `kika.de` page URLs. Treat `n` as plain text, max 120 characters.
- [x] Hide "Senden" if the item has no such page URL.
- [x] Broken or expired link: one plain sentence and "Zur Suche".
- [x] E2E: a second, empty browser context opens the link and lands within 3 s of the position.

## Implementation status (2026-12-30)

- Core: `src/core/merge.ts`, `src/core/share-link.ts`; adapter paging in `src/app/adapters.ts`; variant fallback in `src/app/audio-choice.ts`; UI wiring in `src/main.ts`, `index.html` and `src/styles.css`.
- Unit tests: `tests/unit/merge.test.ts`, `tests/unit/audio-choice.test.ts`, `tests/unit/share-link.test.ts`, plus paging tests in `tests/unit/app-adapters.test.ts`.
- Browser tests: `tests/e2e/paging.spec.ts`, `tests/e2e/share.spec.ts`, updated `tests/e2e/playback.spec.ts`, `tests/e2e/errors.spec.ts`, `tests/e2e/mobile.spec.ts`.
- Live title patterns: `fixtures/mediathekview/query-title-patterns-2026-12-30.json` and `docs/research/mediathekview.md`.
- `scripts/live-smoke.mjs` fills the search field before searching and checks the simplified "Audiodeskription" label plus the selected AD evidence.
