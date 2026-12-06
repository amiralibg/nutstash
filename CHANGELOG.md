# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `@wisp/canvas-core` and `@wisp/canvas-react`: the canvas engine (Yjs document, culling, level of detail, ink, tools, undo, clipboard), with a playground and a performance suite in CI.
- The Wisp canvas at `/canvas` (preview): loose text and tasks, `@time`, `remember:`, images, loops, focus timer, fading, the one thing, ⌘K search, Let go archive, import from Nutstash. Stored in the browser until sync arrives.

### Changed

- Nutstash is now **Wisp**. Packages are `@wisp/*`, images are `ghcr.io/amiralibg/wisp-api` and `wisp-web`, and the image variables are `WISP_IMAGE_PREFIX` and `WISP_VERSION` (the `NUTSTASH_*` names still work). Exports are named `wisp-export-<date>.json`. See [docs/deployment.md](docs/deployment.md) for the upgrade note.
- Pre-release tags publish images under `:next` instead of `:latest`.

## [0.1.0] - 2026-12-05

### Added

- Telegram bot capture: text, forwards (with a link back to channel posts), captions.
- Capture hints: `#area`, `+project`, `~30m`, `!low`/`!high`, `!due`, and plain-language dates in the user's timezone.
- Sorting without AI: keyword rules and a classifier that learns from corrections.
- Optional AI triage (Anthropic or any OpenAI-compatible server) in a background worker.
- `/now` with explainable scoring and Done, Skip, Too big (split), Snooze.
- `/today` and `/plan` with swap and energy.
- Morning brief and evening shutdown on each user's schedule, outside quiet hours.
- Web panel and Telegram Mini App: Now, Inbox with keyboard triage, Today, Projects with "where I left off" notes, Settings, JSON export.
- Telegram Login Widget and Mini App `initData` login.
- Docker Compose deployment, optional Caddy profile, multi-arch images on GHCR, backups.
