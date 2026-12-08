# Architecture

One Postgres database, two Node processes built from the same image, and a static web app behind nginx.

```mermaid
flowchart LR
    TG[Telegram, optional] -- webhook --> WEB
    U[Browser / PWA / desktop] --> WEB[web: nginx]
    WEB -- "/api/*, SSE" --> API[api: Hono + grammY]
    API --> PG[(Postgres)]
    API --> B[(blobs volume)]
    W[worker: pg-boss] --> PG
    API -. optional .-> AI[AI provider]
```

## Processes

| Service   | Entry              | Job                                                                                                           |
| --------- | ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `migrate` | `dist/migrate.mjs` | Applies Drizzle migrations, then exits. `api` and `worker` wait for it                                        |
| `api`     | `dist/server.mjs`  | REST API, canvas sync (HTTP + SSE), blobs, the Telegram webhook and bot. Moves v0.1 data onto the canvas once |
| `worker`  | `dist/worker.mjs`  | Runs jobs: nightly compaction of canvas documents (more with AI and notifications)                            |
| `web`     | nginx              | Serves the built React app and proxies `/api/*` to `api`, so everything lives on one domain                   |

Telegram limits Mini App methods to the domain they were opened on (Bot API 10.2), so the panel, the Mini App and the webhook share one origin.

## Code layout

```text
apps/
├── api/src/
│   ├── canvas/       sync service, derived data (reminders, memory, snapshot), capture, legacy migration, link previews
│   ├── bot/          grammY bot: capture onto the canvas, /now, timezone
│   ├── http/         REST routes: auth, devices, canvas, blobs, settings
│   ├── auth/         Telegram Login Widget, passwords, device tokens
│   ├── server.ts     api entry
│   ├── worker.ts     worker entry
│   └── migrate.ts    migrate entry
├── web/src/          React app: canvas/ (item types, tools, brief, sync), Settings, Login
└── canvas-playground engine demo and performance suite
packages/
├── canvas-core/      the canvas engine (framework-agnostic)
├── canvas-react/     React bindings for the engine
├── shared/           pure logic: lines, @time, fading, brief, search, legacy layout, API shapes
├── db/               Drizzle schema, migrations, queries (every query is scoped by user_id)
└── ai/               provider interface: Anthropic, OpenAI-compatible, none
```

## The canvas document

One Yjs document per user (`canvas_docs`), with updates appended to `canvas_updates` and folded in past 500 or nightly. Browsers keep a full copy in IndexedDB and exchange the difference with the server on every reconnect; edits stream to other devices over SSE. After each change the server recomputes reminders (~10 s) and mirrors memory; a Yjs-free JSON snapshot is written after 5 minutes of activity. Images live on the blobs volume; the document holds only keys.

## A capture, step by step

1. Telegram posts the update to `/api/telegram/webhook/<secret>`; the route checks the path secret and Telegram's secret header.
2. The access middleware drops anyone not in `ALLOWED_TELEGRAM_IDS`.
3. The server loads the user's canvas, puts the message in the `# Inbox` loop (newest on top, bursts joined), and stores the change as a regular update, so open browsers see it within a second.
4. The reply offers Undo and Make it a task.

## Data model

`users`, `canvas_docs`, `canvas_updates`, `devices`, `pairing_codes`, `blobs`, `memory_entries`, `reminders`, `ai_cache`, `ai_usage`, `notification_prefs`, `push_subscriptions`, `notifications_sent`. The v0.1 tables (`areas`, `projects`, `project_notes`, `items`, `day_plans`, `ritual_logs`, `wins`, `triage_words`) are read-only since v0.2.0 and will be dropped in a later release.
