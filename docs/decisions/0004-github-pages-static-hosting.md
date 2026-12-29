# ADR 0004: Static GitHub Pages hosting

## Status

Accepted (2026-12-29). Implements the GitHub Pages target from ADR 0001 and keeps the no-backend rule from ADR 0003.

## Context

The app is a static Vite + TypeScript + hls.js site. GitHub Pages can serve the built `dist/` directory over HTTPS, at a domain root or a project subpath such as `https://<user>.github.io/hoermediathek/`. It has no server runtime, and project sites need asset URLs that work under that subpath.

## Decision

1. Host `dist/` on GitHub Pages through GitHub Actions. The existing `.github/workflows/ci.yml` keeps the `verify` job and adds a `deploy` job. The deploy job runs only on `main` (push or manual `workflow_dispatch`), needs `verify` to pass, and uploads only `dist/`.
2. Set Vite `base: './'` so built script and style URLs are relative. The same build works at a domain root and under a repository subpath, with no hard-coded repository or user name.
3. Keep the app static: no backend, proxy, stored tokens, or server-side code. The browser calls MediathekViewWeb, ZDF Futura and KiKA directly over HTTPS. GitHub Pages HTTPS supplies the secure context needed by Media Session.
4. Document the one-time setup: repository Settings → Pages → Build and deployment → Source: GitHub Actions. After that, a push to `main` or a manual workflow run deploys the verified build.

## Consequences

- The site can be opened on a phone over HTTPS and used with the same browser playback behavior as local development.
- `localStorage` (resume positions, speed) is scoped to the Pages origin.
- Broadcaster CORS behavior, CDN headers and geo-blocking remain external limits. The live smoke runs from localhost, so after deployment the site should be checked from its Pages origin with real content.
- Test screenshots, live reports and fixtures are not deployed. The artifact contains only the production build.
- If Pages is not enabled with the GitHub Actions source, the deploy job fails while the verify job still reports app health.
