# MediathekView research

## Initial findings

- MediathekView indexes multiple German public-broadcaster media libraries.
- MediathekViewWeb provides a web interface and an API/RSS feed for the film database.
- AD-related content may be discoverable through terms such as "Audiodeskription", "Hörfilm", and "Hörfassung".
- Audio-track selection is not consistently represented in the film list.

## Verified findings (2026-12-29)

### Query API

- `POST https://mediathekviewweb.de/api/query` with JSON body.
- POST CORS response observed: `Access-Control-Allow-Origin: *`.
- `OPTIONS` preflight returns HTTP 200 but no `Access-Control-Allow-Origin` header (verified 2026-12-29). Send `Content-Type: text/plain;charset=UTF-8` so the browser makes a CORS simple request without a preflight. The server still returns JSON for this request.
- Example body:

```json
{
  "queries": [
    { "fields": ["channel"], "query": "ZDF" },
    { "fields": ["topic", "title"], "query": "Hörfassung" }
  ],
  "sortBy": "filmlisteTimestamp",
  "sortOrder": "desc",
  "future": false,
  "offset": 0,
  "size": 20
}
```

- Server query semantics (from the reference server code and verified with live queries):
  - Queries with the same field set are OR-ed.
  - Queries with different field sets are AND-ed.
  - Terms inside one query use AND semantics.
- To search `Audiodeskription`, `Hörfilm`, and `Hörfassung` as alternatives, send each term as its own `{ fields: ['topic', 'title'] }` query. Add channels as separate `{ fields: ['channel'] }` queries to filter.
- `GET https://mediathekviewweb.de/api/channels` returns the channel list, including `ZDF`, `ZDF-tivi`, `ZDFneo`, `ZDFinfo`, and `KiKA`.

### Result fields

- Results include `channel`, `topic`, `title`, `description`, `timestamp`, `duration`, `size`, `url_website`, `url_subtitle`, `url_video`, `url_video_low`, `url_video_hd`, `filmlisteTimestamp`, and `id`.
- `url_video*` are progressive MP4 URLs; they do not describe audio tracks.
- `url_website` points to the broadcaster page, which can be mapped to a source adapter:
  - `www.zdf.de` -> ZDF Futura document ID from the last path segment.
  - `www.kika.de` -> KiKA video ID from the last path segment.
  - Other hosts (for example `www.zdfheute.de`) -> progressive MP4 fallback only.
- Fixture: `fixtures/mediathekview/query-ad-and-standard-2026-12-29.json` (two AD items and one standard item).

### AD title patterns observed live (2026-12-30)

Queries for `Hörfassung`, `Audiodeskription` and `Hörfilm` against ZDF and KiKA returned 63 unique items. Observed AD title patterns:

- Prefix: `Hörfassung: Die goldene Gans`, `Hörfassung: Fahrrad`.
- Suffix: `Patient (Hörfassung)`, `114. Ein Köder für die Schlange (Hörfassung)`.
- Combined prefix and suffix: `Hörfassung: Warmes Bier geht nicht (Audiodeskription)`.
- Season/episode tag plus suffix: `Die Last der Lügen - Nach den Romanen von Caroline Graham (S23/E02) (Audiodeskription)`, `Ein Zipfel vom Glück (S09/E21) (Audiodeskription)`.
- Extra accessibility tag after the AD marker: `Nordamerikas versteckte Paradiese (S2022/E01) (Audiodeskription) (Gebärdensprache)`.
- Leading episode number: `226. Miese Nummer (Hörfassung)`, `17. Albtraum im Museum (Hörfassung)`.

The first patterns are stored in `fixtures/mediathekview/query-title-patterns-2026-12-30.json`. The merge normalizer removes prefix and parenthesized `Hörfassung`/`Audiodeskription`/`Hörfilm` markers (ASCII `oe` variants too), and episode extraction understands `(Sxx/Eyy)`, leading `N.` and `Folge N`.

### AD detection limits

- AD entries often have clear title markers (`(Hörfassung)`, `Hörfassung:`, `(Audiodeskription)`) or URL/file markers (`/audiodeskription/`, `audio_description`, `_ad_rhf`).
- Missing markers must stay `unverified`; do not mark a result as AD without positive evidence.
- The film list cannot verify whether a stream has a separate AD audio track; resolve the stream through the ZDF/KiKA adapter and HLS manifest for that.

## Remaining research questions

- What fraction of AD search results resolve through the broadcaster adapters versus only the MP4 fallback?
- Are there reliable metadata fields for children's content age ratings and series/episode matching?
- How stable are the search terms and result ranking over time?

## Validation plan

Query the API with:

- `Audiodeskription`
- `Hörfilm`
- `Hörfassung`
- `KiKA`
- `ZDF`

Classify each result as:

- `separate-hoerfilm`
- `separate-ad-track`
- `mixed-ad-track`
- `unverified`
- `not-ad`
