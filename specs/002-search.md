# Spec 002: Search

## Goal

Provide a mobile-first search interface over MediathekViewWeb and later direct broadcaster catalogs.

## MVP behavior

- Search terms: `Audiodeskription`, `Hörfilm`, `Hörfassung`.
- Optional filters: sender, duration, children's content, AD status.
- Results show title, sender, duration, description, and AD status.
- Results link to a detail view and a play action.
- Search must degrade gracefully if an external API is unavailable.

## Acceptance criteria

- A user can search from a smartphone with one hand.
- Results are readable without horizontal scrolling.
- AD status is visible before playback starts.
- No result is automatically marked as verified AD without validation.

## Implementation status (2026-12-30)

- The minimal start screen has one search field and one "Suchen" button. ZDF and KiKA are always searched; there are no source checkboxes, link input or explanation cards (Spec 006).
- The search adapter supports the three AD terms as separate topic/title queries (OR within that field set) and channel queries for ZDF and KiKA. In the UI, an empty search field does nothing (Spec 007, session 3). Search now pages 30 items at a time; see Spec 007.
- The request uses `POST` with `Content-Type: text/plain;charset=UTF-8` and a JSON body. This is a CORS simple request: the live `OPTIONS` response has no CORS headers, while the POST returns `Access-Control-Allow-Origin: *` and JSON. No proxy is used.
- Result rows show title, series and length; the whole row is a button. There are no descriptions or chips. Every MediathekViewWeb result stays `unverified`; resolution through a broadcaster adapter or HLS manifest is required for positive AD evidence.
- Loading and plain-language German error messages appear near the search form or in the tapped result row (Spec 006).
