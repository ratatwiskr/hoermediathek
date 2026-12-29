# KiKA research

## Initial findings

- KiKA marks programs with audio description using an "AD" indicator.
- AD is activated in the video player through audio settings or a dedicated control.
- KiKA content is particularly relevant for the family/Hörspiel use case.

## Verified findings (2026-12-29)

### AD channel and video metadata

- `GET https://www.kika.de/ackley/v1/channels/videos-mit-hoerfassung-102?platform=kikade`
- CORS response observed: `Access-Control-Allow-Origin: *`.
- Response contains `plusContent` clusters with `teasers`. Each teaser has `id`, `title`, `urlPath`, `broadcastSeriesTitle`, `teaserText`, and `videoDetails`.
- AD teasers carry `videoDetails.videoType: "adContent"` and `videoDetails.hasAdVideo: true`, plus `durationInSeconds` and `ageRating`.
- Fixture: `fixtures/kika/ackley-videos-mit-hoerfassung-2026-12-29.json`.

### Video assets

- `GET https://www.kika.de/_next-api/proxy/v1/videos/{id}/assets?platform=kikade`
- CORS response observed: `Access-Control-Allow-Origin: *`.
- `assets` contains progressive MP4 files (for example 480x270 through 1280x720) and one `type: "auto"` HLS asset.
- The HLS asset URL is a master playlist with an `audiotrack` query parameter, for example
  `audiotrack=0:deu:Audiodeskription,1:deu:TV Ton`.
- `webvttUrl` provides subtitles.
- Fixture: `fixtures/kika/assets-peterchens-mondfahrt-2026-12-29.json`.

### HLS audio rendition groups

- For the captured Peterchens Mondfahrt item, the AD master playlist lists two audio renditions: `Audiodeskription` first with `AUTOSELECT=YES,DEFAULT=YES`, then `TV Ton`.
- `CHARACTERISTICS="public.accessibility.describes-video"` was not present; detect AD by the track label as well.
- Fixture: `fixtures/kika/hls/master-ad-hoerfassung-2026-12-29.m3u8`.

### CORS and limitations

- Akamai HLS and MP4 CDN responses returned CORS headers for a cross-origin request in the probes.
- Some MediathekViewWeb KiKA IDs return 404 on the assets endpoint (for example `patient-folge--hoerfassung-102`). Fall back to the MediathekViewWeb `url_video` MP4 or mark the item unavailable.
- Public video URLs can be built as `https://www.kika.de{urlPath}/{id}`, for example `.../filme/videos/audiodeskription/peterchens-mondfahrt-als-hoerfilm-100`.
- `transmissionType` values observed include `geo` and `online`; geo restrictions remain an external limit.
- Live probes on 2026-12-29 showed variation across KiKA AD entries: some assets point to ARD CDN masters with no `#EXT-X-MEDIA` audio entries (one muxed stream), and some have multiple `Deutsch` renditions with no AD label. Later ZDF-hosted KiKA entries exposed `Audiodeskription` and `TV Ton`.
- Live smoke selects a current KiKA entry whose master exposes an explicit AD rendition. When a KiKA AD entry has no AD-labelled audio track in its manifest, the player does not claim that a separate AD track is selected.

## Remaining research questions

- Which `platform` values (`kikade`, `kikaninchen`, ...) are needed for the smallest useful catalog?
- How do non-AD KiKA videos expose assets and audio tracks in the same API?
- Which KiKA items have a separate HLS master without an AD rendition?

## Validation plan

Start with a manually curated catalog of AD-marked KiKA programs. For each item, verify:

- Public URL.
- Series and episode metadata.
- Stream URL and HLS manifest.
- Audio tracks and AD availability.
- Audio-only playback result on a phone.
- Suitability as a Hörspiel.
