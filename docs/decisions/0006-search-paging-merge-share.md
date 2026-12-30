# ADR 0006: Search paging, duplicate merging and share links

## Status

Accepted (2026-12-30). Implements issue #9, sessions 3, 4 and 5. Keeps the adapter boundaries, AD evidence rules and five status values from ADR 0002/0003/0005 and Spec 001/004.

## Context

Session 2 limited search to one page. The epic adds paging with an explicit "more available" rule, conservative merging of AD and standard entries for the same episode, audio-variant choice on tap, and a serverless share link for a second parent. Real MediathekViewWeb titles use several AD marker patterns (`Hörfassung: X`, `X (Hörfassung)`, `Hörfassung: X (Audiodeskription)`, `X (S03/E07) (Audiodeskription)`, and leading episode numbers). A hint in a title or URL must still never count as AD evidence.

## Decision

1. **Paging.** Search requests 30 items per page with `offset` and the existing newest-first sort (`filmlisteTimestamp desc`). `hasMore` is true only when the server returned a full raw page, counted before filtering to ZDF/KiKA. The next page appends to loaded rows in place; existing rows keep their order and DOM position. A sentinel at the end of the list loads the next page on scroll, and a visible "Mehr laden" button remains as fallback and retry. A new search aborts the old search request, resets paging and clears rows. An empty search field does nothing. Footer states cover loading more, page failure with retry (loaded rows stay) and end of results.
2. **Duplicate merging.** `src/core/merge.ts` is a pure function over all loaded items. Key is lower-cased series plus title with AD title markers removed. Items merge only when both durations are known and differ by at most 60 seconds and episode numbers, where present, agree (`episode` metadata or `(Sxx/Eyy)`, leading `N.` or `Folge N` title patterns). Missing or conflicting data stays separate. A later page adds variants to an existing row without moving it.
3. **Audio choice on tap.** Variants with an AD hint come first, then the others, newest first by `filmlisteTimestamp`/`timestamp`. Each variant resolves through the normal adapter. A hint alone is never evidence. A plan proves AD only with positive evidence plus a usable AD audio rendition (or a progressive source with source evidence). The first proven AD variant wins; otherwise the first playable variant plays normal audio. A failed variant moves to the next one. The player line uses the session 4 labels: "Audiodeskription", "Normalton" or "Audiodeskription nicht bestätigt" (AD-titled item without source evidence). The evidence value stays in state and a tooltip for diagnostics.
4. **Share link.** The hash format is `#play=<encoded HTTPS zdf.de or kika.de page URL>&t=<seconds>&n=<title>`. Only HTTPS page URLs on zdf.de or kika.de are accepted. `n` is treated as plain text and capped at 120 characters. The player shows "Senden" when `navigator.share` exists, otherwise "Link kopieren"; the button is hidden when the item has no shareable page URL. Opening a valid link resolves the page URL, shows the title and a large "Ab m:ss abspielen" button, and starts playback on tap from the link position. The link position overrides any locally saved position. Broken or expired links show one plain sentence ("Dieser Link geht nicht mehr.") and a "Zur Suche" button. No server or account is involved.

## Consequences

- Real title patterns collected from live MediathekViewWeb queries on 2026-12-30 are stored in `fixtures/mediathekview/query-title-patterns-2026-12-30.json` and documented in `docs/research/mediathekview.md`.
- Paging fixtures split across two pages in `fixtures/mediathekview/query-duplicates-page-1-2026-12-30.json` and `query-duplicates-page-2-2026-12-30.json`.
- `searchMediathekView` remains a compatible single-page wrapper around `searchMediathekPage`.
- Share links rely on the existing ZDF/KiKA resolution adapters; an old item that no longer resolves shows the broken-link screen instead of a silent failure.
- Standard audio still never gets an AD label; "Audiodeskription nicht bestätigt" only informs that a title hinted AD without proven evidence.
