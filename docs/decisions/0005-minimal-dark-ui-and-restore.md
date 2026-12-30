# ADR 0005: Minimal dark UI, autoplay on result tap and background restore

## Status

Accepted (2026-12-30). Implements issue #9, sessions 1 and 2. Keeps the adapter boundaries, AD evidence rules and five status values from ADR 0002/0003 and Spec 001/004.

## Context

The MVP had a light/dark theme, source checkboxes, a separate link-input form, explanation cards, result cards with descriptions and AD chips, a hidden-video toggle, speed controls and a manual audio-track list. Tapping a result only opened the player and required a second tap to start playback. A reload restored the last title by switching away from search. Restoring a KiKA title could fall back to the generic name "KiKA video", restoring an item that had used the MediathekViewWeb fallback failed, and a failed restore showed an error on the search screen and deleted the saved title. Errors and loading messages appeared only at the top of the page.

The target user group is parents and grandparents who want a calm text-only audio player. The issue asks for a dark, minimal interface and contextual feedback.

## Decision

1. **Dark-only, text-only UI.** The page uses a fixed dark color scheme with no images, thumbnails or animations. Body text is at least 18 px and interactive targets are at least 48 px at 360×800.
2. **Minimal screens.**
   - Start screen: one search field and one "Suchen" button. ZDF and KiKA are always searched; there are no source checkboxes, no link input and no explanation cards.
   - Result row: title, series and length. The whole row is a button. No descriptions or chips.
   - Player: title, "‹ Suche", large play/pause, −30 s, +30 s, position bar, collapsed sleep timer and one line for the audio type with its evidence source. "Show video", speed controls and the manual track list are not part of the screen. Automatic AD selection still runs from source evidence; manual track switching remains in the core API for later sessions.
3. **Tap to play.** Tapping a result resolves the stream and starts playback after the player is ready. If the browser blocks playback, the player shows a plain message and focuses the large play/pause button.
4. **Restore stays on search.** The last public page metadata is still stored, but restoring it at start runs in the background and keeps the search view. Stream URLs are still never persisted. Restore re-queries MediathekViewWeb by the stored title to recover a fallback stream URL when the broadcaster endpoint fails. KiKA restore uses the stored title when channel metadata has no matching teaser. A failed restore is silent and keeps the saved title for a later attempt.
5. **Contextual, plain-language messages.** Loading and error messages appear near the tapped control: under the search form, in the tapped result row, or in the player card. User-visible errors are short German sentences; internal adapter messages stay in English for unit tests and diagnostics.

## Consequences

- The pasted-link input is no longer visible. The resolution functions stay in `src/app/adapters.ts` for search, restore and tests; a later session can add share-link deep links without new API code.
- Restoring the last title loads it hidden while the user stays on search. The title becomes visible when the user opens the player or starts a new item.
- Manual track switching and speed change are not reachable from the current screen. Storage migration and core selection logic remain unchanged.
- Automated browser tests mock the search adapter and point it at the local synthetic HLS masters instead of pasting an `.m3u8` URL.
- Android lock-screen, Bluetooth and background checks remain manual release checks in `CONTRIBUTING.md`.
