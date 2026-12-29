# ZDF research

## Initial findings

- ZDF provides audio description as a separate audio track for many programs.
- AD can be enabled through the player's audio/language settings.
- The current Mediathek architecture may expose document and stream metadata through newer API endpoints.

## Verified findings (2026-12-29)

### Browser-safe document endpoint

- `GET https://zdf-prod-futura.zdf.de/mediathekV2/document/{canonical-id}`
- CORS response observed: `Access-Control-Allow-Origin: *`
- No token or login required.
- The canonical ID is the last path segment of a public `zdf.de` URL, without `.html`
  (for example `.../die-last-der-luegen-100` -> `die-last-der-luegen-100`).
- Fixture: `fixtures/zdf/futura-die-last-der-luegen-2026-12-29.json`.

### Stream metadata

- `document.formitaeten` is a flat list with `type`, `url`, `quality`, `hd`, `mimeType`, `language`, and `class`.
- Observed `class` values: `main` (TV-Ton), `ot` (Originalton), `ad` (Audiodeskription).
- For programs with AD, the endpoint exposes separate HLS and MP4 URLs for each class.
- HLS master URLs include an `audiotrack` query parameter listing the tracks, for example
  `audiotrack=0:deu:Audiodeskription,1:deu:TV Ton,2:eng:Originalton englisch` for the AD variant.

### HLS audio rendition groups

- `#EXT-X-MEDIA:TYPE=AUDIO` entries are named `TV Ton`, `Originalton englisch`, and `Audiodeskription`.
- In the `class: "ad"` master, `Audiodeskription` is listed first with `AUTOSELECT=YES,DEFAULT=YES`.
- In the `class: "main"` master, `Audiodeskription` is listed third with `AUTOSELECT=NO,DEFAULT=NO`.
- `CHARACTERISTICS="public.accessibility.describes-video"` was not present in the observed manifests; detect AD by name/label as well.
- Fixtures: `fixtures/zdf/hls/master-main-2026-12-29.m3u8`, `fixtures/zdf/hls/master-ad-2026-12-29.m3u8`.

### CORS and limitations

- The public HTML page (`https://www.zdf.de/...`) embeds an API token but does not return `Access-Control-Allow-Origin`; do not scrape it from browser code.
- The Futura endpoint and Akamai HLS/MP4 CDN returned CORS headers for a cross-origin request in the probes.
- Old entries can return 404 from Futura (for example `hoerfassung-die-goldene-gans-102`). Use the MediathekViewWeb progressive URL as a fallback when available.
- `geoLocation` can be `de` or `dach`; geo-blocking remains an external restriction.
- Tokens seen in page HTML must not be committed to fixtures or source.

## Remaining research questions

- How many MediathekViewWeb ZDF items resolve through Futura versus only through the MP4 fallback?
- Does ZDF expose a separate Hörfilmfassung document distinct from the `class: "ad"` track for newer titles?
- Are there live streams or children's items with different `formitaeten` shapes?

## Validation plan

Collect at least 10 representative ZDF examples:

- Children's series episode.
- Documentary.
- Feature film.
- Short-format program.
- Program with a separate Hörfilmfassung.
- Program with an in-stream AD audio track.
- Program with no AD.

For each example, record:

- Public URL and canonical Futura document ID.
- HLS manifest URL.
- Available audio tracks and AD flag or label.
- CORS response headers.
- Whether audio-only playback is possible.
- Manual listening result on a phone.
