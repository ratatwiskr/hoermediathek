# Contributing

## Workflow

- Work in small, independently reviewable changes.
- Start with a spec or issue before implementation.
- Keep external-media integration isolated in adapters.
- Add fixtures for every new external response format or HLS manifest pattern.
- Update documentation when behavior or architecture changes.

## Legal and ethical boundaries

This project streams or links to publicly available content. It must not:

- Host, redistribute, or permanently cache broadcaster media files.
- Bypass access restrictions, authentication, DRM, or regional controls.
- Misrepresent standard audio as audio description.
- Encourage unauthorized downloading or redistribution.

## Mobile testing

Before merging player or UI changes, verify on at least one Android phone:

- Portrait and landscape layouts.
- Touch targets are sufficiently large.
- Playback continues with the screen locked, where permitted by the browser/OS.
- Lock-screen and notification controls work.
- Bluetooth headset controls work.
- Playback position is restored after app restart.
