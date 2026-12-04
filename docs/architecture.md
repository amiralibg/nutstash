# Architecture

One Postgres database, two Node processes built from the same image, and a static web app behind nginx.

```mermaid
flowchart LR
    TG[Telegram] -- webhook --> WEB
    U[Browser / Mini App] --> WEB[web: nginx]
    WEB -- "/api/*" --> API[api: Hono + grammY]
    API --> PG[(Postgres)]
    W[worker: pg-boss] --> PG
    W -- sendMessage / edit --> TG
    W -. optional .-> AI[AI provider]
    API -. optional, split only .-> AI
```

## Processes

| Service   | Entry              | Job                                                                                                              |
| --------- | ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `migrate` | `dist/migrate.mjs` | Applies Drizzle migrations, then exits. `api` and `worker` wait for it                                           |
| `api`     | `dist/server.mjs`  | REST API for the web panel, the Telegram webhook, the bot handlers. Sends jobs                                   |
| `worker`  | `dist/worker.mjs`  | Runs jobs: AI triage, removing the Undo button, and a cron tick every minute for the morning and evening rituals |
| `web`     | nginx              | Serves the built React app and proxies `/api/*` to `api`, so everything lives on one domain                      |

Telegram limits Mini App methods to the domain they were opened on (Bot API 10.2), so the panel, the Mini App and the webhook share one origin.

## Code layout

```text
apps/
├── api/src/
│   ├── bot/          grammY bot: handlers, keyboards, i18n strings, views
│   ├── http/         REST routes, session cookie, DTOs
│   ├── jobs/         queue names and job handlers (triage, undo)
│   ├── services/     triage, scoring glue, day plans, rituals, formatting
│   ├── auth/         Login Widget and Mini App initData verification
│   ├── server.ts     api entry
│   ├── worker.ts     worker entry
│   └── migrate.ts    migrate entry
└── web/src/          React app: pages, components, lib (api, telegram, theme), i18n
packages/
├── shared/           pure logic: capture hints, date parsing, classifier, /now scoring, API shapes
├── db/               Drizzle schema, migrations, queries (every query is scoped by user_id)
└── ai/               provider interface: Anthropic, OpenAI-compatible, none
```

Pure logic lives in `packages/shared` and has plain unit tests. Anything that touches the database is tested against a real Postgres started by Testcontainers.

## A capture, step by step

1. Telegram posts the update to `/api/telegram/webhook/<secret>`. The route checks the path secret and the `X-Telegram-Bot-Api-Secret-Token` header.
2. The access middleware drops anyone not in `ALLOWED_TELEGRAM_IDS`, then finds or creates the user.
3. `triageText` reads the hints (`#area +project ~30m`, dates), applies keyword rules and the words learned from earlier corrections. No network calls, so the reply is instant.
4. The item is saved and the bot replies with area and project buttons and Undo.
5. Two jobs go on the queue: remove Undo after 60 seconds, and (if AI is on for this user) AI triage.
6. The worker runs AI triage, fills only empty fields, and edits the same Telegram message.

## Picking the next task

`packages/shared/src/scoring.ts` scores each open task. The order is: a missed deadline, a deadline within 24 hours, today's plan, already started, energy match, carried over from yesterday, then age. Each skip subtracts points. The top reason is shown to the user, so the choice is never a mystery. AI is never involved here.

## Data model

`users`, `areas`, `projects`, `project_notes`, `items`, `day_plans` + `day_plan_items`, `ritual_logs`, `wins`, `triage_words`. Every table except `users` has `user_id`, and every query filters by it. Sub-tasks are items with `parent_id`. A parent with open sub-tasks is never shown as the next task.
