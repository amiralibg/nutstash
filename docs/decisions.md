# Design decisions

Settled before the first line of code. Each entry: what we chose and why. Change one by editing it here in the same PR as the code.

## Scope

- **Phase 1 Telegram scope:** menu button, `setMyCommands`, inline keyboards, forwarded messages, Mini App basics (theme params, safe areas, Back/Bottom buttons, haptics, fullscreen, home-screen shortcut), Telegram Login Widget and `initData` validation. Private-chat topics, reactions, inline mode, message drafts, live-edited timers and voice move to Phase 2. Keeps the "one weekend" target honest.
- **Checklists** (`sendChecklist`) only work through business connections, so split tasks use an inline keyboard with one row per subtask.
- **Web panel screens:** login, Inbox (home, at `/`), Projects, Settings. Few places on purpose (ADHD: fewer places to check). The web panel shows the list and never picks a task for you; the one-task `/now` lives only in the bot. The Inbox holds everything, each task under its area (today's picks first in their area, marked "Today"; guesses marked "guessed"), snoozed last. One slim line on top shows today's progress, energy and Re-plan. Filters (search, open/done, area) sit in a bottom sheet behind one button; any task opens an editor (add, edit, split, finish, snooze, let go, delete, reopen). Old `/inbox`, `/today` and `/tasks` links redirect home.
- **Dates in the web editor:** a custom picker with quick days (today, tomorrow, this weekend, next week). The time is optional; a date with no time is stored at 23:59 local, as the bot does, and shown without a clock.
- **Desktop layout:** from 1024px in a browser, a side nav replaces the bottom tabs, and Inbox and Projects become list + detail panes. The Mini App keeps the phone layout everywhere, Telegram Desktop included (`desk:` variant and `useDesktop()`).

## Access and users

- `ALLOWED_TELEGRAM_IDS` is required. Empty means the app refuses to start and says why.
- Every table except `users` has `user_id`. Each allowed ID gets isolated data from day one.

## AI is optional, never required

- `.env.example` ships with `AI_PROVIDER=none`. The quickstart needs only a bot token.
- AI keys live in env only (Phase 1). Per-user encrypted keys are a "Later" item.
- Without AI:
  - **Capture hints** (all optional, stripped from the title): `#area`, `+project`, `~30m` estimate, `!low` / `!high` energy, `!due` deadline. Dates in plain words via chrono-node.
  - **Area/project guess:** editable keyword rules per area and project first, then a word-count model learned from your corrections. Capture-reply buttons are always there.
  - **Too big:** the bot asks for the tiniest first step; each line of your reply becomes a subtask.
  - **First step:** optional field. `/now` shows a quiet "✏️ First step" button. Never asked at capture time.
- Explicit hints always beat AI guesses.
- **What AI receives** for triage: item text, area and project names, current date and timezone. Never other items, notes, Telegram ID or name. The morning pick never uses AI.

## Behaviour

- **Triage confirmation:** triaged items are eligible for `/now` immediately. Unconfirmed ones show an "AI guessed" marker; the Inbox lists unconfirmed items.
- **Energy:** the morning brief asks low/med/high with one tap; `/now low` overrides for the moment.
- **Dates:** a _deadline_ (`by`, `due`, `deadline`, `!due`) stays fixed; once past, it pins to the top of `/now` with calm wording. A _soft date_ (default) silently becomes today once past.
- **Ignored morning brief:** the 3 suggestions become today's plan. No reminder.
- **Evening shutdown:** list today's done items (skip silently if none), "What's still in your head?" (messages in the next 30 min get a 🌙 tag), `🌙 Done for today` closes it. Unfinished planned items get a small score boost tomorrow, without comment.
- **Skips:** each skip lowers the score. After 3, the card offers `✂️ Split it · 🗓 Not this week · 🗑 Let it go`.
- **`/now` scoring:** deterministic and explainable: due soon, then in today's plan, then energy match, then age, minus skips.

## Defaults

Morning brief 09:00, evening shutdown 21:30, quiet hours 23:00 to 08:00, 3 picks a day (1 to 50; 50 is only a sanity bound), snooze `1h · tonight 19:00 · tomorrow morning · next week`, no default estimate (scored as about 20 min), Undo on the capture reply for 60 s. Timezone: detected by the Mini App with `Intl`, `/start` offers buttons until then, `DEFAULT_TIMEZONE` as the fallback.

## Tech

- **API framework:** Hono on Node (`@hono/node-server`). Request and response shapes are zod schemas in `packages/shared/src/api.ts`, shared with the web app. (`@hono/zod-openapi` docs were dropped for Phase 1: plain routes were simpler; an OpenAPI page is a "Later" item.)
- **Runtime:** Node 26 (current active LTS), pnpm, TypeScript 6 (strict; typescript-eslint does not support TS 7 yet).
- **Routing:** one domain. The `web` container's nginx serves the SPA and proxies `/api/*` to the API. Required anyway: Telegram locks Mini App methods to the original domain (Bot API 10.2).
- **Web session:** httpOnly, SameSite=Lax cookie with a JWT, issued after a valid Login Widget payload or Mini App `initData`. Bearer tokens only for the Phase 2 CLI.
- **i18n:** all bot and web strings in `en.json` from Phase 1. CSS uses logical properties. Persian in Phase 3.
- **Worker:** `src/worker.ts` inside `apps/api`, built into the same image and run as a separate `worker` compose service. It shares env, DB code and bot rendering with the API, so there is no separate `apps/worker` package.
- **Migrations:** a one-shot `migrate` compose service; `api` and `worker` wait for it to complete.
- **Local dev:** a separate dev bot token, long polling in development, optional cloudflared tunnel for the Mini App.
- **Tests:** Vitest. Testcontainers Postgres for API and job tests, plain unit tests for `shared`.
- **Images:** GitHub Actions builds multi-arch images to GHCR on tags. Dokploy pulls the same images self-hosters use.
- **Workflow:** one branch and PR per slice, squash-merged, conventional commits. Repo private until Phase 1 is deployed and documented, then public at v0.1.0.
- **Look:** calm off-white canvas, warm amber accent, muted green for done. The dark theme is near black (`#0a0a0a`). Dropdowns are the shared Radix `Select`, styled with the tokens, not the browser's native control. Inside Telegram, colors come from `themeParams`.

## Canvas (v0.2, decided 2026-12-06)

Nutstash becomes **Wisp**, a freeform canvas. Every decision for it, with the reasons, lives in [canvas-plan.md](canvas-plan.md). Where it contradicts an entry above (Mini App, rituals, Telegram-only login, the amber look), the canvas plan wins from v0.2.0 on.

**Shapes are ink (v0.4, decided 2026-12-08).** Rectangles, ellipses and arrows live in `canvas-core` as part of the built-in `ink` type (a `shape` record in its data, plus three core tools), not as a separate item type or a Wisp-only example. A shape is a stroke someone could have drawn: the same SVG layer, codec, hit test, eraser and box resize apply, and Wisp's loop rule (`ink` + `meta.loop`) makes a rectangle or ellipse a project with no new code in the brief, the Inbox, the server or the AI summary. A separate type would have needed its own renderer path and loop detection in four places. The cost is that the engine owns a small amount of drawing style (the wobble), which is why it is seeded and deterministic.

**Awareness is an engine plugin, push on change, local only (decided 2026-12-09).** Items push their siblings out of the way when this client changes them, instead of Tidy being the only repair. It is a plugin (`@wisp/canvas-core/awareness`, its own entry point) because the engine will be published and a layout rule shouldn't be on for everyone; `canvas-core` stays free of Wisp ideas (the app says what is solid, what is a container, how a container grows). It reacts only to local changes, at the end of a change and never mid-drag, so two clients never fight and sync stays cheap; its edits join the change's undo step. The rejected alternatives: a constraint solver over the whole canvas on every frame (cost, and it fights the user while dragging), and server-side resolution (the server doesn't know measured sizes; its capture planners keep making room in their own section, and the client does the rest when the owner next edits there). Pin and stack mode are the app's data (`meta.pinned`, `meta.stack` in Wisp), read through the plugin's `pinned` and `stack` callbacks, so the engine still never reads `meta`.

Since v0.2.0 the sections above describe Nutstash v0.1 and are kept for history. The bot's menu button now lists commands: Telegram's menu button can only open a Mini App or the command list, and the Mini App is gone, so links to the canvas ride on the bot's replies instead.
