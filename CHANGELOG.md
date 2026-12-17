# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.4.0] - 2026-12-17

### Added

- **List / Hub view** (`G` or `Canvas | List` top-right): a fast, zero-panning daily hub over the same canvas document, with quick-add into any section, Today / Inbox / Upcoming / All / Section tabs, Done today count, `Archive done`, and 1-click `↗` jump back to the canvas.
- **Section jump bar & Settings shortcut** top-right: jump straight to any loop (`Inbox`, `Work`, `Life`…) with live open-task counts, and reach Settings in one click.
- **Repeating tasks**: `@daily`, `@weekdays`, `@weekly` (with optional weekday), and `@monthly` (with optional clock time) plus quick Repeat presets in the task popover and a live Repeating task entry in Add. Completing a repeating task logs it in Done today and rolls its due time forward across canvas, List view, and Telegram.
- **Brief upgrades**: surfaces **Inbox** items (with `Done` and `Move`), **This week** (next 7 days), **Done today** count, **Clear done** (archives completed tasks), and task-level **One thing** controls directly in the Brief and task popover.
- **Upgraded ⌘K palette**: jump to sections, run quick actions (`Switch to List/Canvas`, `Archive completed tasks`, `Tidy all loops`, theme toggle, `Open Settings`), and search all live + archived lines in a frosted glass modal matching the rest of the UI.
- **Telegram `/inbox`** with inline `✅ Done` buttons, plus section names and Inbox counts in `/now`.
- **Canvas awareness, pinning & stacked loops**: blocks and loops make room for each other. When a block grows or you drop something, what it now overlaps slides out of the way (down, or right when it sat beside it), a loop carries what's inside it, and the loops around grow to fit. It all glides into place and one ⌘Z takes it back. Hold ⌘ while dropping to place something exactly. While you drag, what will move shows as a dashed outline where it will land. **Pin** something (select it, press P, or Add → Pin or unpin) and it never gets pushed; **Stack this loop** (Add menu) keeps what's in a loop as a neat list as it grows. Only your own edits do this; synced changes from other devices arrive as they are.
- **Sections, shapes, reshaping, resize handles & inline editing**: hand-drawn rectangles, ellipses, and bound arrows; 8-handle resize with snapping; point reshaping; live-preview inline text editing; loops as nested areas & projects with task movement and a starter canvas.
- **Archive**, beside Let go: put a task away from its date chip (or a quiet block from the brief) and it stays until you restore or delete it. Let go still purges after 30 days. The Archive panel (toolbar) has both tabs, with Restore and Delete for good; ⌘K finds both.
- Motion: the brief unfolds out of its pill and folds back into it (a sheet that rises on phones); Add, Tips, the task popover and the Archive grow out of what opened them and shrink back on close; search drops in over a blurred scrim. Reduced motion turns it off.

### Changed

- **Durable items stay crisp**: only text blocks with open tasks fade and tilt; `# headings`, notes, images, links, voice notes, timers, and ink stay sharp. Clicking **Keep** no longer counts postponements on undated tasks.
- **Click-to-place caret**: clicking a text block places the caret where you clicked instead of jumping to the end of the last line.
- A loop no longer grows only when the text inside it runs past its edge; that is now part of the canvas making room (above), which also moves the loops below it.
- Bot: text captures arrive as tasks (`[ ]` on the first line; the rest stays as plain lines under it). **Make it a note** under the reply takes the box off, and **Make it a task** puts it back. The reply says which: "☑️ Task in your Inbox." / "📝 Note in Work".
- New mark: a small flame with a bright heart, on a near-black tile with a faint glow. Every icon is regenerated (web, PWA, macOS, Windows, Linux, menu bar, tray, bot avatar, social and README images), and there's a new Telegram description picture (`brand/out/bot-description.png`). The menu bar and tray use a one-colour version.

### Fixed

- Tidy made loops bigger every time, and could drag a whole area around when tidying a project inside it. Tidy now fits each loop snugly around what is in it (keeping its drawn corners), shrinks loops that are too big, and a second Tidy changes nothing.
- Bot: "Moved to …" showed the section in braces (`{Work}`), and names with `&` were escaped twice.

## [0.2.0] - 2026-12-07

Wisp: the canvas is the app.

### Added

- The canvas at `/`: loose text and tasks with `@time`, `remember:`, ink and loops, images, voice notes, link cards, focus timers; fading, the one thing, the brief and notes in the margin; ⌘K search and a 30-day Let go archive; works offline and syncs.
- Sync over HTTP and SSE, with a server copy of every canvas, nightly compaction, and derived reminders and memory.
- Sign-in with email and password for the owner (`OWNER_EMAIL`, `OWNER_PASSWORD_HASH`); Telegram is optional.
- Device pairing (Settings → Devices) with bearer tokens.
- Bot capture onto the canvas: photos, voice notes, links, forwards with their source, bursts joined, Undo and Make it a task; `/now` as a pocket brief.
- The v0.1 data of every user is laid out on their canvas on first start.

### Removed

- The Inbox, Projects, Now and Today pages, the Telegram Mini App, `/today`, `/plan`, `/shutdown`, the morning brief and evening shutdown, the keyword classifier.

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
