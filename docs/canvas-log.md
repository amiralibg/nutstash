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

**Not yet:** snapping, alignment guides and keyboard navigation between items (done later, see "Phase 2 follow-up" below); the brief and notes beside items (Phase 3); the phone layout beyond the compact toolbar (Phase 3, with the brief as a bottom sheet).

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

## Phase 2 follow-up: snapping, guides, keyboard navigation

**Done** (PR #40):

- Moving items snaps their left, centre and right edges (and top, middle, bottom) to items around the viewport, 6 screen pixels by default, with 1px alignment guides in the screen-space overlay. Hold ⌘/Ctrl to skip. Ink strokes aren't snap targets, so a loop doesn't pull text around. `editor.snapping` (`setEnabled`, `threshold`, `targets`), `createEditor({ snapping })`, and the pure `snapMove`.
- `editor.commands.selectInDirection(dir)`: Alt+arrows, or plain arrows with nothing selected, move the selection to the nearest item that way, pan to it when it's off screen, focus it and announce it.
- The Tips panel's stale "Old pages" link now opens Settings, which the canvas had no way to reach.

**Benchmarks** (same harness as Phase 1, M4 Air, production build): pan/zoom p95 16.8 ms, main thread 0.61 ms/frame; zoom across every LOD p95 16.7 ms; drag 0.65 ms scripting per frame (unchanged with snapping in the path); open 7,000 items median 85 ms. core + react 25.2 KB gzipped of 40.

**Demo:** in the playground or on the canvas, drag a block near another: it lines up and guides appear. Select one and press Alt+→.

**Not done:** snapping while resizing.

## Phase 5: AI brain

**Done** (PRs #41, #42 and the voice slice):

- `packages/ai` has two model slots behind one structured-output call per provider: `AI_MODEL_SMART` (default `claude-sonnet-5-5`) for the brief, `AI_MODEL_FAST` (default `claude-haiku-5-5`) for "start here" and fuzzy dates. `AI_MODEL` from v0.1 fills both when they aren't set. The v0.1 triage and split prompts are gone.
- **AI brief**, a per-user switch in Settings, off by default. The canvas sends the blocks it already builds for the rule-based brief; the server turns them into the summary in `docs/ai-providers.md` (ids swapped for short refs), calls the smart model, and answers with up to three lines, four notes beside items and two patterns. Reused for 30 minutes. Lines show under the rule lines with a hollow ✧, patterns under "Noticed", notes in the margin with Got it.
- **Start here** on Now rows and quiet notes: the fast model's first step lands as `→ step` under the task.
- **Fuzzy dates**: an `@token` that isn't a fixed form and that chrono-node can't read gets its due time from the fast model; the words stay as typed. Without AI it keeps its "?" chip.
- `ai_cache` (brief, steps, dates; purged after 7 days) and `ai_usage` with a cap of `AI_DAILY_CAP` calls per user per UTC day (200). Every answer can be null with a reason (`unavailable`, `off`, `cap`, `error`); the canvas keeps its rules in each case.
- **Voice notes**: with `WHISPER_MODEL` set, a voice note to the bot is transcribed (any OpenAI-compatible `/audio/transcriptions`) and captured as text, so `@3pm` and `remember:` work. It counts against the daily cap. Without it, or when it fails, the note stays a playable voice item.
- `docs/ai-providers.md` rewritten: what each call sends, an example payload, what is never sent, caching, the cap, voice.

**Demo:** set `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`, turn on Settings → AI brief, open the canvas. Write `[ ] dentist @after-the-holidays`: the chip loses its "?". In the brief, press Start here on something due.

**Decision made while building:** the brief's input comes from the browser, not the server snapshot, because loop names need the ink geometry the snapshot doesn't keep. The server still owns the payload: it rebuilds it from those blocks and caps it (120 blocks, 40 lines, 300 characters).

**Open questions:** none blocking.

## Phase 6: quick capture

**Done** (share target PR, desktop PR):

- **Share target.** The PWA manifest declares one for text, links and images. A small service worker (`apps/web/public/sw.js`) catches the POST, keeps the share in Cache Storage and opens the canvas, which sends it to the new `POST /api/capture`: the bot's capture path (Inbox loop, newest on top, bursts per source, `@time` tasks, `remember:`, link cards). Images are resized on the phone and uploaded as blobs first.
- **Desktop app** (`apps/desktop`, Tauri v2): bundles the web build. First run asks for the server and a pairing code; the device token goes to the OS keychain. ⌃⌥Space (Ctrl+Alt+Space) opens a capture window that posts to `/api/capture` and queues offline. Closing keeps Wisp in the menu bar / tray, which shows the one thing and the Now count. Open at login is offered once, after the first capture. Title bar as plan section 3 describes: a transparent drag strip (52px under the native traffic lights on macOS with Marky's empty unified toolbar, 48px elsewhere) showing the one thing; small glass window controls on Windows and Linux. No window translucency.
- The web app sends every request through `lib/server.ts` (origin plus bearer token); the API allows the Tauri origins through CORS. The canvas works offline from IndexedDB as before.
- CI (`.github/workflows/desktop.yml`) builds unsigned bundles for macOS (both architectures), Windows and Linux on `v*` tags and attaches them to the release. `docs/desktop.md` covers install, first launch of unsigned builds, pairing and capture.

**Verified locally:** `tauri build` produces a 4.1 MB `Wisp.app` on macOS; the binary starts and registers the hotkey without errors. Windows and Linux are built only in CI.

**Demo:** phone: install the PWA, share a page to Wisp, it lands in the Inbox. Desktop: install from the release, pair with a code from Settings → Devices, press ⌃⌥Space anywhere, type, Enter.

**Open questions:** the hotkey is changeable through `set_hotkey` but there is no settings screen for it yet.

## Phase 7: notifications

**Done** (notifications PR):

- A worker job every minute sends due reminders (lines with a time, and timer ends) from the `reminders` table by web push and/or Telegram, as each user picks in Settings → Reminders. Due in the last 12 hours only; turning a channel on starts it fresh, so there's no backlog.
- Quiet hours (Settings → Rhythm) hold reminders back until they end.
- `notifications_sent` has one row per reminder and channel, written before sending: no reminder goes out twice on one channel. A failed send frees its row for the next minute; push endpoints that are gone (404/410) are removed.
- Telegram reminders carry Done and +1h (they work from the worker, which has no bot: the buttons carry the sent row's id, checked against the person pressing). +1h snoozes the line; `reminders` now uses the snooze end as the due time, so the reminder comes back an hour later.
- Web push via VAPID (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, optional `VAPID_SUBJECT`). The service worker shows the notification; a click opens the canvas on that item (`/?item=…`).

**Demo:** set the VAPID keys, open Settings → Reminders, turn on "On this device" and/or Telegram. Write `[ ] stretch @` plus a time two minutes ahead and wait.

**Open questions:** none blocking.

## v0.4.0: the owner's feedback on v0.3.0

The owner tried v0.3.0 and asked for readable glass, hand-drawn shapes, free resizing and reshaping, and loops that don't crowd. One PR per slice.

**Glass panels are glass again** (glass PR). The brief, Tips, Add menu, search and the notes beside items showed the canvas straight through: Lightning CSS, Vite's minifier, folded `backdrop-filter` and `-webkit-backdrop-filter` into the prefixed one alone when the prefixed line came second, so Chrome and Firefox got no blur at all (Safari and the desktop app's WebKit were fine). The prefixed line now comes first and both survive the build. The tint went from 4.5 % white to `rgb(18 18 22 / 0.78)` (light: `rgb(248 249 253 / 0.82)`) so loop outlines and headings can't be read through a panel, and the drop shadow is gone: panels keep the hairline and the thin top highlight only. The search scrim follows the theme. An e2e test checks the computed blur, the opacity and that every shadow layer is inset, so a build change can't drop it again.

**Loops with room to breathe** (loop layout PR). Migrated canvases had project loops overlapping inside their area and text running out of its loop. Two causes: `legacyToCanvas` sized everything on fixed cells and one 27px row per line (lines wrap at 456px, so long tasks took three or four rows), and imported loops were ellipses drawn through the corners of their box, so anything in a corner sat outside the outline.

- `packages/shared/src/canvas/layout.ts`: `estimateTextSize` (Geist metrics, wrapping, headings, indents; it leans wide), `packRows`, `tidyLayout`, `loopOutline` (a wobbly rounded rectangle whose ends cross, seeded, that keeps its box's corners inside) and `growOutlineToFit` (stretches an outline at its middle so corners keep their shape and the far sides stay put).
- `legacyToCanvas` now lays each project out from its estimated content plus 40px, packs projects in rows inside their area with 56px between loops, pads areas by 64px and spaces areas 220px apart on a grid whose columns and rows fit their widest and tallest area. The snapshot changed on purpose; new tests check the owner's crowded case: every block inside its innermost loop with padding, no two blocks overlapping, no two sibling loops closer than 40px. Rendered with real Geist in Chromium, no text crosses its loop.
- The server's capture path stacks Inbox captures 32px apart using the same estimate, pushes older captures down when a burst grows the top block, and stretches the Inbox loop when the pile runs past it. Which blocks count as stacked is now "inside the Inbox loop" rather than a fixed 1800px window.
- Users already migrated keep their canvas. **Add → Tidy this loop** re-lays out what is directly inside the selected loop (or the loop at the centre of the screen): heading first, then the rest in reading order in rows as wide as the loop; nested loops move with what is in them; the loop grows to fit. One undo step.
- When a text edit leaves a block running past the edge of the loop it starts in, the loop stretches around it (checked again as the block is re-measured).
- Fixed on the way: after choosing an Add menu entry, keyboard focus was left on a button that no longer existed, so ⌘Z and the arrows did nothing until you clicked the canvas. The menu now hands focus back to the canvas.

**Resize freely** (resize PR).

- Selections have eight handles. Edges change one dimension and corners both, on their own; Shift keeps the ratio (an edge then grows the other side evenly about the middle); Alt resizes from the centre. Text and images still scale evenly, so a selection of only those shows corners only and keeps its shape.
- Item types pick `resize: "scale" | "box" | "none"`, and `box` types may define `resizeTo`. Ink (and so every loop) is now `box`: `resizeInk` moves the points and keeps the pen at the width it showed, so a loop gets wider without a fatter line.
- Snapping while resizing: the edges a handle moves snap to the left, centre and right (top, middle, bottom) of items around the viewport, with the same guides; ⌘/Ctrl skips it. Snapping nudges the pointer, so Shift and Alt still hold. This closes the "snapping while resizing" leftover from the Phase 2 follow-up.
- One undo step per drag. Fixed on the way: `transformEnd` fired after the gesture's undo step closed, so Wisp's "touched" update became a step of its own and the first ⌘Z after any drag or resize seemed to do nothing. It now fires inside the step.
- Tests: `resizeBox`, `mapBox`, `snapResize` and editor flows (ink stretched by its points with the same pen, Alt from the centre, snapping, undo) in `packages/canvas-core/test/resize.test.ts`; an e2e flow resizes a loop by its right edge (wider, same height, same pen thickness measured on the outline), then by a corner with Shift, then undoes each drag.

**Benchmarks** (M4 Air, production build, same harness): pan/zoom p95 16.8 ms, main thread 0.61 ms/frame; zoom across every LOD p95 16.7 ms; drag 0.57 ms scripting per frame; open 7,000 items median 94 ms. core + react 26.3 KB gzipped of 40.

**Hand-drawn shapes** (shapes PR).

- New tools next to Draw, in the toolbar and the Add menu: **R** rectangle, **O** ellipse, **L** arrow. A stays Add; L follows Figma and Excalidraw ("line"). Tips list them. Drag to size; Shift makes a square or circle, or snaps an arrow to 15°.
- They look drawn: points come from the shape's geometry with a seeded two-sine wobble (at most a couple of pixels), the rectangle's and ellipse's ends cross, the arrow bows a little and its head is drawn tip-first. The seed lives in the item, so every render and every client draws the same shape. Shapes keep their dense, even points and draw with a steadier pen (little thinning or streamline), so corners stay corners and the tint follows the line.
- Where they live (recorded in `docs/decisions.md` and plan section 6): in `canvas-core`, as part of the built-in `ink` type, with a `shape` record (`kind`, `seed`, `from`, `to`, arrow bindings) in its data. Being ink, they need no new renderer path, and Wisp's loop rule applies unchanged: a rectangle or ellipse becomes a loop (same hue and tint; a heading inside names it; `isLoop` and `loopName` work), so the brief, the Inbox and the AI see it as a section. An arrow is never a loop.
- Resizing a shape redraws it from the mapped drag points with the same seed and pen, so the wobble doesn't stretch.
- **Attached arrows** shipped: an arrow whose end lands on an item stores where on it (0–1 across its bounds), and follows when that item moves (same undo step). Dragging the arrow on its own lets go. Only this client's edits trigger a redraw; other clients get the redrawn arrow through sync.
- Tools can declare `usesShift`, so Shift+drag in a shape tool constrains the shape instead of switching to Draw.
- Tests: shape geometry, determinism, constraints, the tools, redraw on resize, bindings with undo (`packages/canvas-core/test/shapes.test.ts`); an e2e flow draws all three by key and from the Add menu, checks the rectangle and circle are tinted loops and the arrow isn't, and drags the text an arrow points at.

**Benchmarks** (M4 Air): pan/zoom p95 16.8 ms, main thread 0.63 ms/frame; zoom across every LOD p95 16.8 ms; drag 0.69 ms scripting per frame (the arrow-binding listener is in the path; 0.57 before); open 7,000 items median 89 ms. core + react 28.5 KB gzipped of 40.

**Reshape** (reshape PR).

- Double-click (or Enter on) a loop, a freehand stroke or a shape: points appear along the outline, at most 24, picked by Ramer–Douglas–Peucker with a growing tolerance (ends always kept; a near-perfect rectangle gets extra points so it isn't only corners). The resize handles hide meanwhile.
- Dragging a point bends the outline smoothly: points between it and the neighbouring handles follow with a cosine falloff by distance along the stroke, so the neighbours stay put and nothing kinks. One undo step per drag. Escape, a press anywhere but the stroke, or selecting something else leaves.
- A reshaped shape becomes a freehand stroke (its `shape` record goes, since the points no longer come from it) but keeps the even pen it was drawn with (`even`), so it doesn't thin out. A reshaped loop stays a loop.
- Engine: `editor.reshape` (`start`, `stop`, `points`), `reshapeHandles`, `bendPoints`, `worldInkPoints`; the select tool's `reshaping` state; points drawn in the screen overlay as `data-handle="p:k"`.
- Tests: handle picking, bending (moves, neighbours fixed, smooth), the editor flow with undo, shapes turning freehand, the ways out (`packages/canvas-core/test/reshape.test.ts`); an e2e flow double-clicks a loop, drags its lowest point down, undoes, and leaves with Escape.

**Benchmarks** (M4 Air): pan/zoom p95 16.8 ms, main thread 0.55 ms/frame; zoom across every LOD p95 16.8 ms; drag 0.36 ms scripting per frame; open 7,000 items median 101 ms. core + react 29.6 KB gzipped of 40.

**Deployed:** `v0.4.0-alpha.1` (all five slices, #48 to #52) publishes `wisp-api:next` and `wisp-web:next` plus desktop bundles. With `WISP_VERSION=next` in Dokploy it's live. `v0.4.0` (`:latest`) follows once the owner has tried it.

**Demo:** open a busy canvas and press `?`: the Tips panel is readable over loops. `R`, `O` and `L` draw a box, an ellipse and an arrow; write a `# heading` in the box to name the project, end an arrow on a block and drag the block. Select a loop and pull its right edge (Shift on a corner keeps its shape, Alt from the centre). Double-click it to drag points along the outline. Add → Tidy this loop lays out a crowded loop.

**Open questions:** the toolbar now holds eight tools (about 960px on desktop) and wasn't checked on a phone; the M1 Air budget run is still pending.

## v0.4.0: the owner's second round (after v0.4.0-alpha.1)

**Typing looks like the text** (inline editing PR). Opening a block swapped it for a plain-text box: a border, every line at body size, `# Wesend` and `[ ]` spelled out. The editor is now a live preview, the way Notion and Typora edit: one line element per line with the classes the finished block uses, so a heading stays big, tasks keep their ring and indent, steps stay soft, and the only sign of editing is the caret. The syntax at the start of a line isn't editable text: typing `[ ] ` or `# ` at the start turns the line into a task or heading, Backspace at the start turns it back, Enter carries the ring to the next line (Enter on an empty task line ends the list, as before), and paste is split into lines by hand. A dim `#` hangs in the margin of a heading being edited; `@time` chips appear once you leave. The old app's amber keyboard focus ring no longer frames the block. `apps/web/src/canvas/live-lines.ts` holds the logic, with jsdom tests for painting, the `[ ] `/`# ` shortcuts, Enter, Backspace, paste and stray text.

**A filled default to look at, and an imported layout that fits** (examples PR).

- **Tips → Fill with examples** puts believable tasks into Inbox, Work (with Landing page and Wesend as project loops), Life, Health and Admin: dues, a step, a done task. When those loops already exist (the owner's migrated canvas has them, empty), the examples go under what's in them and the loop grows to fit; missing ones are drawn to the right of everything. The layout is `legacyToCanvas` on a small synthetic export, so it has the import's spacing. Everything is an ordinary item marked `meta.example`: edit it, tick it, move it. **Remove examples** (same place) takes away what's left, without filling Let go.
- **Add → Tidy all loops** tidies every loop, innermost first, so projects fit their text before their area makes room for them; one undo step. For canvases imported before the new layout, blocks go back to their loop by import id (`legacy-project-items-7` belongs to `legacy-loop-project-7`), which is what puts "need to test and fix landing page templates" back inside Landin. Tidy estimates text that hasn't been measured yet instead of using a placeholder size.
- `loopName` now prefers a loop's own heading, the topmost one not inside a smaller loop; before, an area holding projects could be named after one of them.
- **Zoomed out** (the "simple" level of detail), a block showed only its first line in large type, which made full loops look empty and let long lines run into the next loop. It now shows the heading at its real size and a quiet bar for each other line (rings for tasks), so a block keeps its footprint and reads as full.
- Tests: `examples.test.ts` (examples into an empty canvas and into existing loops: every block inside its loop, nothing overlapping, area loops apart; Remove; Tidy all with import ids); an e2e flow fills, checks, and removes.

**Captures join the Inbox, and zoomed out stays readable** (capture PR).

- A Telegram (or share, or desktop) capture used to land as its own block just under the Inbox heading, and only earlier captures moved down, so on a canvas with its own Inbox tasks (the examples, or anything typed) the new line sat on top of them. Text now joins the Inbox's list (the topmost text block under the heading): newest on top, a burst from the same source within two minutes kept together in order. Everything else inside the Inbox loop (images, notes, nested loops) moves down by however much the list grew, and the loop stretches to fit. Images, voice and links still arrive as their own items at the top, with the rest pushed down. Undo and "Make it a task" work by line id, so taking a capture back out of a shared list leaves the rest alone. The bot still says "added to your last note" only for a burst.
- Example lines carry `example: true`, so **Remove examples** keeps a capture that landed in an example block, and keeps an example loop (with its heading) that holds anything of yours.
- **Zoomed out** (0.2–0.5), blocks show their real lines at their real size: headings, task rings, steps, with no buttons or chips. Bars are gone. Below 0.2 the engine's boxes take over, as before.
- Drawn loops (imports, examples, the server's Inbox) end with a short, neat overlap instead of a long pen tail that read as a stray line.
- Tests: the owner's case (an Inbox with its own list and a note below, a capture, a burst, undo) in `capture.test.ts`; Remove examples keeping a capture and its loop in `examples.test.ts`. The API capture test reads the canvas through a fresh service, since a service keeps documents in memory.

**Sections: loops are areas and projects, tasks are tasks** (sections PR).

The owner asked for drawn loops and rectangles to be real projects and categories, tasks to be movable between them from the canvas and from Telegram, a popover for a task's date, and a canvas that starts filled for new people, without example buttons.

- `packages/shared/src/canvas/sections.ts`: a loop with its own `# heading` is a section; a section inside another is its project (`Work › Landing page`). A section's list is the topmost text block directly in it. Pure planners (`planAddLines`, `planMoveLines`, `planRemoveLines`) return operations (set lines, create a block, move down, grow an outline, delete) that the server applies to the Yjs document and the canvas applies through its store, so both move tasks the same way: on top of the target list (under its heading, or a new list under the heading), everything below moved down by what the list grew, the section and the sections around it stretched to fit. A task moves with its steps and sub-tasks, ids and history intact.
- **Telegram.** `#area` and `+project` in a capture (v0.1's hints) send it straight to that section, by exact name, then prefix, then substring (`#work +landin` → Work › Landing page); tokens that name nothing stay in the text. Every reply to a text capture carries a button per section (up to ten, two to a row); a tap moves it there and the reply says where. Undo and Make it a task follow the lines wherever they moved. `/help` mentions the hints.
- **The task popover.** A task's date chip is a button, and a task without a date shows a small calendar on hover (or when its block is selected; always faintly on touch screens). Either opens a popover: Today, Tonight, Tomorrow, This weekend, Next week, Pick… (date and time), Clear, Move to (every section, nested, the current one marked), Done and Let go (that task alone goes to the archive, restorable). The old native "?" picker is gone; an unread token opens the same popover.
- **A starter canvas.** Someone new (no v0.1 tasks or projects, an empty canvas) gets Inbox, Work with two projects, Life, Health and Admin with a few believable tasks and dues, laid out by `legacyToCanvas` from `starterExport`. It happens in the same once-per-user migration, which now also runs when the web app first asks for the canvas, so accounts made after a server start get it too. Fill with examples and Remove examples are gone; existing canvases keep what they have.
- Fixed on the way: closing the popover hands the keyboard back to the canvas (so ⌘Z works), and the date input behind "Pick…" no longer covers the whole popover.
- Tests: sections (naming, nesting, lists, finding by typed name, adding with room made, moving with steps) in `shared`; routing, moving and undo after a move on the server; an e2e flow adds a date from the calendar, changes it from the chip, moves the task into a rectangle section and undoes.

## Awareness: the canvas makes room (stage 1 of 3: push on grow and drop)

The owner's case: in the `Work` area, the `Wesend` project grew as tasks were added, ran into `Landing page` below it, and its text spilled over the edge. Tidy repaired it only when asked. Now the canvas stays clash-free as you work.

**Done** (PR "feat: awareness, stage 1"):

- **Engine plugins.** `createEditor({ plugins })`; a plugin is `{ name, setup(editor) → { api, dispose? } }` and `editor.plugin(name)` returns its API. No plugin is on by default.
- **`@wisp/canvas-core/awareness`**, its own entry point (3.3 KB gzipped). It reacts to this client's own changes only, once per change: at the end of a transaction, when a drag, resize or `history.group` settles (never mid-drag), and when an item it just saw change is measured at a new size. Siblings the changed item overlaps are pushed: what was below goes down, what was beside goes right, others the shorter way; top to bottom, each clearing everything placed before it, up to 3 deep, then the rest of the column slides as one piece. A pushed loop carries what's in it. Then the container grows (never shrinks), which may push its own siblings, up the chain. Pushes join the change's undo step and glide for 200 ms (not with reduced motion).
- Generic engine hooks it needs: `StoreChange.before`, the store's `measure` event, `history.inGesture` / `onSettle` / `amend`, `renderer.itemElement`.
- **Wisp** (`apps/web/src/canvas/awareness.ts`): text, images, voice, links, timers and loops are solid; loops are containers (a loop must hold another loop's whole outline, and any other item's centre, as in Tidy's `ownerOf`); a loop grows by stretching its drawn line at the middle (`growOutlineToFit`), so corners keep their shape. A block open for typing waits until you leave it. Holding ⌘ while dropping places something exactly (the Tidy e2e uses it to pile blocks on purpose). `fitLoopAround` and `growLoopTo` are gone: the plugin does their job and also moves what's below.
- **Server capture paths are unchanged.** The section planners (`planAddLines` and friends) still lay out captures on the server; their edits arrive by sync, which awareness never acts on (a unit test applies a planner's capture to a server copy and syncs it in: nothing extra moves, nothing to undo).

**Demo:**

```sh
pnpm dev   # sign in, open /
```

Draw a big rectangle (Work) with two rectangles inside it, one above the other, each with a `# heading`. Open the top one's heading and add tasks with Enter until the block runs past the rectangle: on Escape the top rectangle stretches, the bottom one glides down with its heading, and Work stretches to hold it. ⌘Z once puts everything back. Drop a block onto another: the one underneath slides out of the way; hold ⌘ while dropping to pile them.

Engine only: `pnpm --filter @wisp/canvas-playground dev` and open `/?aware=1` (boxes push each other; there are no frames in the seed, the perf test makes them).

**Benchmarks** (production build, headless Chromium, M4 Air, awareness installed for every test):

| Metric                                      | Budget   | Before | With awareness |
| ------------------------------------------- | -------- | ------ | -------------- |
| Pan/zoom p95 frame                          | 60 fps   | 16.8   | 16.8 ms        |
| Pan/zoom main thread per frame              | (track)  | 0.62   | 0.61 ms        |
| Zoom 1 → 0.06 → 1 p95 frame                 | 60 fps   | 16.8   | 16.7 ms        |
| Drag one item, scripting per frame          | < 4 ms   | 0.65   | 0.75 ms        |
| Open 7,000 items from IndexedDB             | < 300 ms | 83     | 88 ms          |
| Awareness, 300 grows among 8,320 items: p95 | < 2 ms   | –      | 0.2 ms         |
| (same) mean / worst                         |          | –      | 0.06 / 0.9 ms  |
| core + react, gzip, without Yjs             | < 40 KB  | –      | 29.9 KB        |
| awareness entry, gzip                       | < 4 KB   | –      | 3.3 KB         |

The stress case grows 300 boxes, half on the open 5,000-item grid and half inside 40 frames of 32 tightly packed boxes (cascades and frame growth), about 6,000 pushes in all. The figure is planning time; writing the moves costs what any move of those items costs.

**Decisions made while building:**

- Which way to push comes from where the neighbour was before the change (below → down, beside → right), not from the shorter distance alone: a block growing by 400 px over a list pushed the list sideways otherwise.
- Pushed items are placed top to bottom, each clearing everything already placed, rather than item by item from each pusher: stacked neighbours otherwise piled up on the same spot and used up the cascade depth.
- Past the cascade limit the column slides as one piece only as far as things are actually in the way, not to the container's bottom: on the open canvas an unbounded column meant moving hundreds of items.
- A measured size change joins the undo step of the change it follows (`history.amend`), and only when it writes something: amending with nothing to do kept the capture window open and merged later edits into one step.

**Open questions:**

- On the open canvas (no container), a big grow in a dense area can cascade far: in an early version of the stress case a single grow moved ~800 items in ~50 ms. Bounded by real collisions now, but nothing caps it.
- Text that has never been measured (off screen) counts at the text type's placeholder size, 240 × 30. Pushes happen next to what you changed, which is on screen, so this hasn't shown up.

## Awareness, stage 2: drag preview

**Done** (PR "feat: awareness, stage 2"): while you drag or resize, each block or loop that would be pushed shows as a dashed outline where it will land, and a loop that would grow shows a dotted outline of its new size. Nothing moves until you let go; then they glide to exactly those places. The preview is the same planner run dry, at most every 80 ms while things are changing, never per frame; the outlines live in the engine's overlay and follow the camera. A drag that ends where it started (or is cancelled with Escape) pushes nothing, even next to things that already overlapped.

**Demo:** write two blocks one above the other, switch to Move (`v`) and drag the top one onto the bottom one: a dashed outline appears below, where the bottom block will go. Let go and it glides there. Drag back to where you started and let go: nothing moves.

**CI numbers for stage 1** (ubuntu-latest, from PR #63): pan/zoom p95 16.7 ms (main thread 0.96 ms/frame), zoom out/in p95 16.8 ms, drag 0.41 ms/frame, open 231 ms, awareness mean 0.14 ms / p95 0.4 ms / worst 1.9 ms. The CI baseline for the awareness metric is now recorded.

**Benchmarks** (same setup as stage 1): drag one item 0.79 ms scripting per frame (budget 4 ms; 0.75 without preview), pan/zoom p95 16.8 ms, open 90 ms, awareness p95 0.2 ms. Gzipped awareness entry 4.2 KB (limit raised to 5 KB).

**Open questions:** none.

## Awareness, stage 3: pin and stack

**Done** (PR "feat: awareness, stage 3"):

- **Pin.** Select something and press `P` (or Add → Pin or unpin) to pin it; again to unpin. A pinned block or loop is never pushed, and what gets pushed toward it moves past it instead of onto it. Pinned blocks show a small accent dot at their top corner and pinned loops a faint glow. Stored as `meta.pinned`, so it syncs, and pinning is one undo step.
- **Stack mode.** Add → Stack this loop (the selected loop, or the one in the middle of the screen) turns a loop into a list: its blocks line up under the first one, in their current top-to-bottom order, 24 px apart, and stay that way as they grow, when one is dropped in (at the place in the list where you drop it), or when one is removed, which closes the gap on the next change. Pinned blocks in it stay put and the list flows past them. The same entry turns it back into a free layout, which leaves things where they are. Stored as `meta.stack` on the loop.
- Engine: `pinned` now makes items obstacles too, and there's a new `stack` option and `api.arrange(id)`.

**Demo:** write two blocks one above the other, select the lower one with Move and press `P` (a dot appears); drag the upper one onto it: no ghost, and it stays. Draw a rectangle in the middle of the screen with a `# heading` and two blocks scattered inside, click empty canvas, Add → Stack this loop: they line up as a list. Add a few lines to the first one: the others move down and the rectangle stretches.

**Benchmarks:** stack and pin add no per-frame work; the stress case is unchanged (p95 0.2 ms locally). Awareness entry 4.6 KB gzipped (limit 5 KB).

**Open questions:**

- Stack mode lays out every member of the loop on each change inside it, so a very long stacked list costs in proportion to its length (fine at hundreds; not measured beyond).
- Removing an item from a stacked loop doesn't close the gap until the next change inside it: awareness only reacts to items that changed size or position, and a deleted item has neither.
