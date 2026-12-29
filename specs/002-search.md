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

## Implementation status (2026-12-29)

- The search form sends the three AD terms as separate topic/title queries (OR within that field set) when the input is empty, and adds channel queries for ZDF/KiKA. Source checkboxes default to both ZDF and KiKA.
- The request uses `POST` with `Content-Type: text/plain;charset=UTF-8` and a JSON body. This is a CORS simple request: the live `OPTIONS` response has no CORS headers, while the POST returns `Access-Control-Allow-Origin: *` and JSON. No proxy is used.
- Every MediathekViewWeb result is shown as `AD not checked`; title/URL markers are shown only as a separate hint chip. Resolution through a broadcaster adapter or HLS manifest is required for positive AD evidence.
- HTTP, format and network/CORS failures show a specific error; an empty source selection is rejected.
