# Agent working agreement

This repository is developed with AI-assisted, agentic workflows. Agents must work in small, verifiable increments and must not invent unsupported facts about broadcaster APIs or media streams.

## Operating rules

1. Read the relevant spec in `specs/` before implementing a feature.
2. Create or update an ADR in `docs/decisions/` before changing architecture, data contracts, external integrations, or playback strategy.
3. Treat ZDF, KiKA, and MediathekViewWeb as external, potentially unstable systems. Never hard-code assumptions without a fixture or documented research note.
4. Store representative API responses, HLS manifests, and player metadata in `fixtures/`.
5. Prefer small adapters with explicit interfaces over direct API calls from UI components.
6. Mark audio-description availability explicitly: `separate-hoerfilm`, `separate-ad-track`, `mixed-ad-track`, `not-ad`, or `unverified`.
7. Never present standard audio as audio description. Always show the evidence source for an AD label (source metadata or user listening test).
8. Do not implement media downloading, redistribution, DRM circumvention, or permanent hosting of broadcaster content.
9. Keep the UI mobile-first: large touch targets, one-handed navigation, accessible controls, and no desktop-only assumptions.
10. Ensure playback controls work with the lock screen, notification shade, Bluetooth controls, and background playback where the platform permits it.

## Definition of done

- Spec and acceptance criteria are updated.
- Code is covered by meaningful unit or fixture tests where practical.
- Manual playback checklist is updated when player behavior changes.
- README and relevant documentation reflect the current behavior.
- No secrets, credentials, personal URLs, or broadcaster media files are committed.

## Recommended workflow

1. Create or select a small issue.
2. Write or update the spec and acceptance criteria.
3. Add fixtures or a research note.
4. Implement behind a clear adapter/service boundary.
5. Add tests and a manual verification checklist.
6. Open a pull request with a concise change summary and validation evidence.
