# Spec 002: Search

## Goal

Provide a mobile-first search interface over MediathekViewWeb and later direct broadcaster catalogs.

## MVP behavior

- Search terms: `Audiodeskription`, `Hörfilm`, `Hörfassung`.
- Optional filters: sender, duration, children's content, AD status.
- Results show title, sender, duration, description, and AD status.
- Results link to a detail view and a play action.
- Search must degrade gracefully if an external API is unavailable.

## Acceptance criteria

- A user can search from a smartphone with one hand.
- Results are readable without horizontal scrolling.
- AD status is visible before playback starts.
- No result is automatically marked as verified AD without validation.
