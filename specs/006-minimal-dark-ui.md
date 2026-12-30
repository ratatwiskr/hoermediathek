# Spec 006: Minimal dark UI and session 1/2 bugfixes

## Goal

Deliver a calm, dark, text-only search and player for parents and grandparents, with reliable tap-to-play and background restore.

## Acceptance criteria

### Session 1: Bugfixes

- [x] Tapping a result starts playback. If the browser blocks autoplay, the player shows a large play button and focuses it.
- [x] The app opens on search. Restoring the last title does not switch to the player.
- [x] A restored KiKA title keeps its stored name and never becomes "KiKA video".
- [x] A failed restore stays silent on the search screen and keeps the saved title.
- [x] Restore works when playback used the MediathekViewWeb fallback stream.
- [x] Loading and error messages appear where the user tapped, not only at the top of the page.

### Session 2: Minimal dark UI

- [x] Dark by default. Text only: no images, thumbnails or animations.
- [x] Start screen: one search field and one button "Suchen". No source checkboxes (always ZDF and KiKA), no link input, no explanation cards.
- [x] Result row: title, series, length. The whole row is the button. No descriptions or chips.
- [x] Player: title, "‹ Suche", large play/pause, −30 s, +30 s, position bar, sleep timer (collapsed), one line for the audio type with evidence source.
- [x] "Show video", speed and the track list are removed from the screen.
- [x] Plain-language errors in German, for example "Das geht gerade nicht. Bitte nochmal versuchen."
- [x] 360×800: touch targets at least 48 px, body text at least 18 px, no horizontal scroll, axe clean.
- [x] `tests/e2e/` and `scripts/live-smoke.mjs` use the new selectors.

## Behavior notes

- AD evidence rules stay unchanged (Spec 004). Session 4 (Spec 007) simplifies the audio-type line to `Audiodeskription`, `Normalton` or `Audiodeskription nicht bestätigt`; the evidence value stays in app state and the label tooltip.
- Stream URLs are never written to storage. Restore re-queries MediathekViewWeb by stored title to recover a fallback URL.
- Failed restore attempts do not delete the saved last title.
- Search always queries ZDF and KiKA with the existing three AD terms when the field is empty.

## Implementation status (2026-12-30)

- Session 3/4/5 additions are tracked in Spec 007 and ADR 0006. The audio-type line from session 2 was simplified in session 4.

- Implemented in `index.html`, `src/styles.css`, `src/main.ts`, `src/app/adapters.ts`, `src/app/playback.ts` and `src/app/errors.ts`.
- Unit tests: `tests/unit/restore.test.ts` and `tests/unit/errors.test.ts`; existing adapter/core tests stay unchanged and green.
- Browser tests: `tests/e2e/playback.spec.ts`, `errors.spec.ts` and `mobile.spec.ts` cover autoplay and blocked autoplay, background restore, KiKA title preservation, MediathekViewWeb fallback restore, silent failed restore, contextual messages, standard-only streams, dark-only layout, 18 px text, 48 px touch targets, axe and focus visibility.
- `scripts/live-smoke.mjs` uses the new search/result/player selectors and the development-only `window.__HM_TEST__` hooks for search results and direct target opening.
