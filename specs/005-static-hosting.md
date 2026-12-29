# Spec 005: Static GitHub Pages deployment

## Goal

Deliver the built app as a static GitHub Pages site over HTTPS, including under a repository subpath.

## Acceptance criteria

- The production build uses relative asset URLs, so it loads at a domain root and under `/<repo>/` without hard-coded repository names.
- `npm run verify` stays the offline quality gate. The deploy job runs on `main` (push or manual dispatch) only after `verify` passes.
- The Pages artifact contains only `dist/`. No secrets, test reports, screenshots, fixtures or generated test media are deployed.
- No backend, proxy, token storage or server-side code is added. The browser calls the documented HTTPS APIs directly.
- GitHub Pages HTTPS provides a secure context for Media Session; existing search, paste-link playback, controls and local storage behavior stay unchanged.
- Documentation explains the one-time Pages setting (Source: GitHub Actions), the deployed URL pattern and the remaining CORS/geo limits.

## Implementation status (2026-12-29)

- `vite.config.ts` sets `base: './'`.
- `.github/workflows/ci.yml` is the "CI and GitHub Pages" workflow: `verify` runs the offline gate; `deploy` publishes `dist/` with `actions/configure-pages`, `actions/upload-pages-artifact` and `actions/deploy-pages` after `verify` passes on `main`.
- `README.md`, `docs/architecture.md`, `CONTRIBUTING.md` and ADR 0004 document setup and limits.
