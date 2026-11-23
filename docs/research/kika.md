# KiKA research

## Initial findings

- KiKA marks programs with audio description using an "AD" indicator.
- AD is activated in the video player through audio settings or a dedicated control.
- KiKA content is particularly relevant for the family/Hörspiel use case.

## Research questions

- Which KiKA pages or APIs expose program metadata and stream URLs?
- How is AD represented in metadata versus player controls?
- Are AD tracks separate HLS renditions or mixed into the main audio stream?
- Are there stable identifiers for series, episodes, and AD versions?
- What CORS behavior applies to KiKA APIs and media CDNs?

## Validation plan

Start with a manually curated catalog of AD-marked KiKA programs. For each item, verify:

- Public URL.
- Series and episode metadata.
- Stream URL.
- Audio tracks.
- AD availability.
- Audio-only playback result.
- Suitability as a Hörspiel.
