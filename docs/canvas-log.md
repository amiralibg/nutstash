# Canvas log

One entry per phase of the [canvas plan](canvas-plan.md): how to demo it, benchmark numbers for engine changes, and open questions. Newest at the bottom.

## Phase 0: rename to Wisp (in progress)

**Done** (PR "chore: rename Nutstash to Wisp"):

- Packages are `@wisp/*`; the root package is `wisp`.
- Images are `wisp-api` and `wisp-web`. The compose file reads `WISP_IMAGE_PREFIX` / `WISP_VERSION`, falling back to the old `NUTSTASH_*` names so a running Dokploy setup keeps resolving.
- Pre-release tags (`v0.2.0-alpha.N`) publish `:next`, never `:latest`. This is how each phase gets deployed before v0.2.0.
- UI, bot strings, menu button, manifest, page title, export file name (`wisp-export-*`, format id `wisp-export`), backup file names, docs and README say Wisp. The wordmark in the side nav is `wisp`.
- Kept on purpose: the Postgres role and database default to `nutstash`, so existing volumes keep working. The compose project name is now `wisp`; plain-Compose installs set `COMPOSE_PROJECT_NAME=nutstash` (see `docs/deployment.md`).
- Plan sections 2 and 4 re-checked against `main` after #19 to #27 and corrected.
- `docs/canvas-prototype.html` is in `.prettierignore`: `main` was failing `format:check` after #28 because of it.

**Demo:** open the web app: the tab title, the manifest name and the side-nav wordmark say Wisp. `/help` in the bot says "How to use Wisp".

**Manual steps for the owner:**

1. Rename the GitHub repo `amiralibg/nutstash` → `amiralibg/wisp` (Settings → General). GitHub redirects the old URLs; then run `git remote set-url origin git@github.com:amiralibg/wisp.git` in local clones.
2. In @BotFather: `/setname` → "Wisp". Keep the username.
3. In Dokploy: if the env sets `NUTSTASH_VERSION` or `NUTSTASH_IMAGE_PREFIX`, rename them to `WISP_*` (the old names keep working for now). To follow the canvas phases, set `WISP_VERSION=next`.
4. Final v0.1.x under the old image names: from the `v0.1.0` tag, cut a `release/0.1` branch whose API logs, at startup, "Nutstash is now Wisp: switch to ghcr.io/amiralibg/wisp-api and wisp-web", keep the old `nutstash-*` image names in `release.yml` there, and tag `v0.1.1`. Then add a note to the old GHCR package pages.

**Open questions:** none yet.

**Brand (picked 2026-12-06: A + B).** The owner chose mark A (one stroke that loops and thins away) for large sizes and B (a dot with a fading trail) for tiny ones. `brand/src` holds both marks; `pnpm brand` exports the web icons, macOS ICNS, Windows ICO, Linux PNGs, menu bar template, tray icons, bot avatar, GitHub social preview, README header and wordmark. Manual: upload `brand/out/bot-avatar.png` in @BotFather and `brand/out/github-social.png` in the repo settings.

## Phase 1: engine core

**Done** (PR #31): `packages/canvas-core` and `packages/canvas-react` as specified in plan sections 5 and 6, `apps/canvas-playground` with a stress mode, and the Playwright performance suite with baselines and a 15 % regression gate in CI.

**Demo:**

```sh
pnpm --filter @wisp/canvas-playground dev
# http://localhost:5180                         small board
# http://localhost:5180/?stress=5000&strokes=2000   stress mode
# http://localhost:5180/?stress=5000&strokes=2000&db=mine   persisted in IndexedDB
```

Drag items, Shift+drag to draw, `D` draw, `E` erase, marquee on empty canvas, corner handles resize, ⌘Z/⇧⌘Z, ⌘C/⌘V/⌘D, arrows nudge, Shift+1 fit, pinch or ⌘+scroll to zoom, Alt+scroll resizes the item under the cursor. The stats line (top right) shows fps, mounted items, level of detail and React commits.

**Benchmarks** (production build, headless Chromium, 1280×800, 5,000 items + 2,000 strokes):

| Metric                                  | Budget    | Dev machine (M4 Air) | CI (ubuntu-latest) |
| --------------------------------------- | --------- | -------------------- | ------------------ |
| Pan/zoom p95 frame                      | 60 fps    | 16.8 ms              | 16.7 ms            |
| Pan/zoom main thread per frame          | (tracked) | 0.62 ms              | 0.85 ms            |
| Zoom 1 → 0.06 → 1 p95 frame (every LOD) | 60 fps    | 16.8 ms              | 16.8 ms (worst 33) |
| React commits while panning in margin   | 0         | 0                    | 0                  |
| Drag one item, scripting per frame      | < 4 ms    | 0.65 ms              | 0.29 ms            |
| Open 7,000 items from IndexedDB         | < 300 ms  | 83 ms                | 248 ms             |
| core + react, gzip, without Yjs         | < 40 KB   | 23.6 KB              | 23.6 KB            |

Frame times are capped by vsync, so p95 near 16.7 ms means no dropped frames at 60 Hz.

**Decisions made while building:**

- "Zero React commits during pan/zoom" is measured while panning and zooming inside the culling margin. Panning far enough to bring new items into the margin mounts them, and mounting React items is a commit. The engine batches those into one commit per frame.
- The regression gate adds a small absolute floor per metric (1 ms for frame times, 0.3–0.5 ms for scripting, 20 ms for open) on top of the 15 %, so sub-millisecond metrics don't fail on noise.
- Snapshots keep `data` identity when only geometry changes, so a drag doesn't re-render the item's component.
- Pointer capture starts only once a press becomes a drag, so plain clicks still reach buttons inside items.
- Core CSS uses `:where(.cv-root)` so the host's own classes win.

**Open questions:**

- The plan asks for absolute budgets measured on the owner's M1 Air. This machine is an M4 Air. Run `PERF_BUDGETS=1 pnpm --filter @wisp/canvas-playground perf` on the M1 and paste the numbers here.
- Phase 1 has nothing user-facing to deploy; the first deploy is Phase 2's `/canvas`.

## Phase 2: the Wisp canvas at `/canvas`

**Done** (PR #32 for the domain logic, then the canvas PR):

- `packages/shared/src/canvas`: `@time` (`@3pm @14:30 @today @tonight @tomorrow @fri`, `@fri 14:30`, `@dec 18`, then chrono-node, else a "?" chip), lines with stable ids (`reconcileLines` keeps ids through edits, ticks and inserts and counts pushing a time later as a postponement), fading (2 → 7 days), 4am days, search, `legacyToCanvas`.
- `apps/web/src/canvas`: text blocks (tasks, headings, steps, `@time` chips, stale lines losing contrast), `remember:` lines going to memory, images (IndexedDB blob store, 256/1024/2560 variants made in a worker), loops (a closed stroke gets a hue and a tint), focus timer; Write and Task tools on top of the engine's Move, Draw and Erase; toolbar, Add menu with "Coming soon" entries, hints, tips; fading through `decorate()`; press and hold for the one thing (spotlight, clears at 4am, "Yesterday's one thing… again?"); reward pill; ⌘K search over every line and the Let go archive with Restore; everything deleted on purpose goes to Let go for 30 days; y-indexeddb persistence per user; "Import from Nutstash" in the tips panel; light theme toggle there too (dark by default, the system setting is ignored).
- Playwright flows in `apps/web/e2e/canvas.spec.ts`: write, tick, search, let go and restore, reload; closed loop vs open stroke; press and hold.

**Demo:** sign in, open `/canvas`. Click and type. `[ ] ` starts a task and Enter keeps the list going; `@3pm` adds a time; `remember: …` vanishes into memory. Hold a block for half a second to make it the one thing. ⌘K finds any line. `I` draws; close a loop around some text to make a project. Tips (`?`) has "Import from Nutstash".

**Deploy:** tag `v0.2.0-alpha.1` publishes `wisp-api:next` and `wisp-web:next`. With `WISP_VERSION=next` in Dokploy, `/canvas` is live next to the old pages. The data stays in the browser (IndexedDB) until Phase 4 adds sync.

**Not yet:** snapping, alignment guides and keyboard navigation between items (a later slice); the brief and notes beside items (Phase 3); the phone layout beyond the compact toolbar (Phase 3, with the brief as a bottom sheet).

**Open questions:** none blocking.

## Phase 3: the brief and notes beside items

**Done:**

- `buildBrief`, `notesFor` and `territoryCheck` in `packages/shared/src/canvas/brief.ts`, all rule-based and unit-tested: greeting by the hour, "Last here … ago · N things changed since", lines from memory (sharp hours, water and breaks after 45 minutes, a running timer), the one thing, **Now** (due, not snoozed, less than 3 days late), **Later today** (next 12 hours), **Going quiet** (open tasks in blocks faded past 20 %), and the territory rule (a new loop while memory asks to be checked about dropping a project).
- The brief panel (glass, top left; a bottom sheet on phones; `B` folds it into a pill) with Done, +1h, Keep and Let go, "Moved N times", "+N more", the memory list with forget and "Teach me something…".
- Notes beside items in the engine's world-space annotation layer, so they pan and zoom without re-rendering: "Due now" with Done/+1h, "In 2h", "5 days quiet. Still yours?" with Keep/Let go, "Just this" next to the spotlit one thing.
- Dev controls (in dev builds, or with `?dev`): skip ahead a day, real time, reset canvas. The canvas clock is skewable; timers stay on real time.
- `remember:` lines fly into the brief's Memory heading.
- New README screenshots: `docs/images/canvas.png`, `canvas-search.png`, made by `SCREENSHOTS=1 pnpm --filter @wisp/web exec playwright test screenshots`.

**Demo:** `/canvas?dev`. Write `[ ] pay rent @today` and `[ ] renew passport`, then "Skip ahead a day" a few times: rent shows in Now (and "Due now" beside it), the passport block fades and shows in Going quiet. Keep brings it back.

**Deployed:** Phase 2 as `v0.2.0-alpha.1` (`:next`). Phase 3 ships as `v0.2.0-alpha.2`.

**Open questions:** none.

## Phase 4: the server, then v0.2.0

**Done** (PRs #36, #37 and the capture and v0.2.0 PRs):

- **Sync**: `canvas_docs` + `canvas_updates`; `GET /api/canvas/:id?since=`, `POST …/updates`, SSE `…/events`; a browser provider next to IndexedDB that exchanges differences on every reconnect and flushes with `keepalive` on page hide. Compaction past 500 updates and nightly (worker). Reminders recomputed ~10 s after changes, the memory mirror, and a JSON snapshot after 5 minutes of activity.
- **Blobs** on a `blobs-data` volume (`PUT/GET /api/blobs/:key`), included in `backup.sh`.
- **Owner sign-in** with email and argon2id password (rate-limited). The first sign-in takes over the first allowed Telegram account so v0.1 data stays. Telegram is optional.
- **Pairing**: Settings → Devices shows a 10-minute code; devices get a bearer token (hashed at rest), accepted everywhere including SSE.
- **Capture path** on the server (Yjs through `@wisp/canvas-core/headless`): captures go into the `# Inbox` loop newest on top, bursts within two minutes join one block, `@time` captures that read like tasks arrive as `[ ]`, `remember:` goes to memory, photos and voice notes become items, bare links become link cards (server-side previews with SSRF guards), forwards keep their source link. Replies carry Undo and Make it a task. `/now` is the pocket brief with Done and +1h.
- **v0.2.0**: on start, every user not yet migrated gets their v0.1 data laid out on the canvas (deterministic ids, so a browser that already imported in the preview isn't doubled). The canvas is at `/`; the Inbox and Projects pages, the Mini App, `/today`, `/plan`, `/shutdown`, rituals and the classifier are gone. Old tables stay read-only for a release.

**Demo:** `docker compose up -d` with `OWNER_EMAIL`/`OWNER_PASSWORD_HASH`; sign in; write on the canvas; open the same URL in another browser and watch edits arrive. Send the bot a photo, a link, `call the bank @3pm`, then `/now`.

**Deviation from the plan, with the reason:** the bot's menu button lists commands instead of opening the canvas. Telegram's menu button can only open a Mini App or the command list, and the Mini App was dropped; `/start`, `/now` and capture replies carry an "Open the canvas" link button instead. Recorded in `docs/decisions.md`.

**Deploy:** `v0.2.0` publishes `:latest`. Back up first; the migration is additive.

**Manual for the owner:** after upgrading, add `OWNER_EMAIL` and `OWNER_PASSWORD_HASH` to Dokploy's environment if you want email sign-in; mount nothing by hand (Compose declares the blobs volume).

**Open questions:** none blocking.
