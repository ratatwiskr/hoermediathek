# MediathekView research

## Initial findings

- MediathekView indexes multiple German public-broadcaster media libraries.
- MediathekViewWeb provides a web interface and an API/RSS feed for the film database.
- AD-related content may be discoverable through terms such as "Audiodeskription", "Hörfilm", and "Hörfassung".
- Audio-track selection is not consistently represented in the film list.

## Research questions

- What are the current API/RSS endpoints and parameters?
- Which fields reliably identify sender, title, duration, description, and stream URL?
- How reliably can AD be detected from title, topic, or description?
- Are separate AD entries exposed for ZDF and KiKA?
- What are the CORS characteristics of the API?

## Validation plan

Query the API/RSS feed with:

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
