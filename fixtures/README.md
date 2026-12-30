# Fixtures

Store anonymized, non-secret examples of external responses and HLS manifests here.

## Structure

```text
fixtures/
├── zdf/
│   ├── futura-die-last-der-luegen-2026-12-29.json
│   └── hls/
│       ├── master-main-2026-12-29.m3u8
│       ├── master-ad-2026-12-29.m3u8
│       └── master-standard-2026-12-29.m3u8
├── kika/
│   ├── ackley-videos-mit-hoerfassung-2026-12-29.json
│   ├── assets-peterchens-mondfahrt-2026-12-29.json
│   └── hls/
│       ├── master-ad-hoerfassung-2026-12-29.m3u8
│       └── master-standard-2026-12-29.m3u8
├── mediathekview/
│   ├── query-ad-and-standard-2026-12-29.json
│   ├── query-title-patterns-2026-12-30.json
│   ├── query-duplicates-page-1-2026-12-30.json
│   └── query-duplicates-page-2-2026-12-30.json
├── hls/
│   └── master-characteristics-2026-12-29.m3u8
└── schema/
    ├── zdf-futura.schema.json
    ├── kika-channel.schema.json
    ├── kika-assets.schema.json
    └── mvw-query.schema.json
```

## Notes

- Live responses were captured on 2026-12-29 and trimmed to the fields used by the core adapters.
- Public CDN URLs in the ZDF/KiKA/HLS fixtures are redacted to `media.example`; query parameters such as `audiotrack=...` and HLS attributes are preserved. The MediathekViewWeb fixture keeps the public result URLs because tests assert the URL-to-adapter mapping.
- No tokens, cookies, credentials, or private URLs are stored.
- `fixtures/kika/hls/master-standard-2026-12-29.m3u8`, `fixtures/zdf/hls/master-standard-2026-12-29.m3u8`, and `fixtures/hls/master-characteristics-2026-12-29.m3u8` are synthetic representative fixtures:
  - the standard masters keep the source manifest shape with the AD rendition removed;
  - the characteristics master tests the RFC 8216 `public.accessibility.describes-video` marker with a neutral track name.
- `fixtures/kika/assets-peterchens-mondfahrt-2026-12-29.json` keeps three progressive MP4 assets and the HLS master asset (the capture also contained lower-resolution MP4s).
- `fixtures/zdf/futura-die-last-der-luegen-2026-12-29.json` keeps the HLS `auto` and MP4 `hd` entries for `main`, `ot`, and `ad`.
- `fixtures/mediathekview/query-title-patterns-2026-12-30.json` contains real AD title patterns from live MediathekViewWeb queries on 2026-12-30: prefix, suffix, combined prefix/suffix, season/episode tags, extra accessibility tags and a leading episode number. CDN stream URLs are redacted.
- `fixtures/mediathekview/query-duplicates-page-1-2026-12-30.json` (30 items) and `query-duplicates-page-2-2026-12-30.json` (3 items) cover paging and duplicate merging across pages: both title patterns, a later-page variant for an existing row, a matching episode number, a non-mergeable case in unit tests and a new row. Filler rows are synthetic test data.
- KiKA AD channel entries are not uniform: some current entries resolve to CDN masters without an AD-labelled audio rendition or without any audio track list. Fixtures represent the captured Peterchens Mondfahrt entry with two labelled audio renditions; no fixture claims that every KiKA AD entry has a separately selectable AD track.
- `npm run validate:fixtures` validates the four JSON fixtures against `fixtures/schema/` and checks every HLS master for `#EXTM3U`, a variant stream and an audio rendition with a URI.
- Generated test media in `tests/.generated/`, screenshots and the live report in `artifacts/` are gitignored and must not be committed.

## Rules

- Do not commit credentials, cookies, tokens, or private URLs.
- Redact personal or access-restricted data.
- Name fixtures by source, program, and capture date where possible.
- Include a short note describing what the fixture demonstrates.
- Update the matching JSON schema and validation checks when a new external shape is added.
