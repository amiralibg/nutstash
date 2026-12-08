# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Notes: any item can be a task or a note. Bot captures are tasks; "Make it a note" in the reply flips it. Notes stay out of the plan and `/now`.
- Archive: put any task or note away and restore it later, untouched. `GET /api/items?view=archived|notes`, `POST /api/items/:id/archive|unarchive`.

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
