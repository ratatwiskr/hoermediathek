# Architecture

## Layers

```text
UI (mobile-first)
  ├── Search & catalog views
  ├── Player / mini player
  ├── Hörreihen & favorites
  └── Settings & child mode

Application services
  ├── Catalog service
  ├── Search service
  ├── Playback service
  ├── AD track selector
  └── Local storage service

Adapters
  ├── MediathekViewWeb adapter
  ├── ZDF adapter
  └── KiKA adapter

External systems
  ├── MediathekViewWeb API/RSS
  ├── ZDF Mediathek
  └── KiKA Mediathek
```

## Key decisions

- The UI must not depend on a specific broadcaster API.
- Every external source is isolated behind an adapter.
- HLS playback uses hls.js; the app controls track selection and playback state.
- Audio description is a first-class catalog and playback concept.
- A small serverless adapter/proxy may be introduced if browser CORS or API stability requires it.

## Mobile playback

The player must support:

- Audio-first UI with optional hidden video surface.
- Background playback where the browser and OS permit it.
- Media Session metadata and controls.
- Lock-screen and notification controls.
- Bluetooth / headset button handling.
- Resume playback from the last known position.
- Sleep timer.

## AD selection strategy

1. Prefer a separately indexed Hörfilmfassung.
2. Prefer a separately selectable AD audio track in HLS.
3. If AD is only available within a mixed video stream, play the video stream with the visual surface hidden and label it clearly.
4. If no AD is verifiable, do not label the item as a Hörfilm.
