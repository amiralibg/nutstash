# Wisp canvas: plan

Status: **approved 2026-12-06**, after a grilling session. Decisions are final unless this file changes in the same PR as the code.
Spec for look and behaviour: [`canvas-prototype.html`](canvas-prototype.html) (throwaway; copy the behaviour, not the code).

Nutstash becomes **Wisp**: a freeform black canvas of loose text, tasks, ink and images that fades what you neglect, remembers what matters to you, and tells you what needs attention.

## 1. How we work

- Build all seven phases without stopping. Each phase ends with an entry in [`canvas-log.md`](canvas-log.md): how to demo it, benchmark numbers for engine changes, open questions. Stop only when something truly needs the owner.
- Work on `main`, one branch and PR per slice, squash-merged by the agent. Conventional commits.
- Deploy each phase to the VPS (Dokploy). The canvas lives at `/canvas` beside the old pages until the **v0.2.0 switch-over**, which migrates every user's data on startup and removes the old pages.
- v0.1.0 gets bug fixes only.
- Strict TypeScript, no `any` in public APIs. Unit tests for `shared` and engine logic; Playwright for key flows and performance.

## 2. Starting point (v0.1.x, re-checked 2026-12-06 at the rename)

pnpm 12 + Turborepo, Node 26, TS 6 strict. `apps/api` is **Hono** + grammY + pg-boss worker. `apps/web` is Vite + React 19 + TanStack Query + react-router 8 + Tailwind 4 + i18next + Radix Select/Popover, Inter (web panel and Telegram Mini App). `packages/db` (Drizzle/Postgres), `packages/shared` (capture hints, chrono dates, timezone helpers, classifier, `/now` scoring, zod API shapes), `packages/ai` (Anthropic / OpenAI-compatible / none). Telegram login → JWT cookie, `ALLOWED_TELEGRAM_IDS`. Docker images on GHCR (published on `v*` tags), Dokploy on the VPS.

Web screens today: Login, **Inbox at `/`** (every task under its area, today's picks first, filters in a sheet, a task editor sheet with a custom date picker), Projects (list + "where I left off" notes), Settings (incl. JSON export). The Now and Today screens and the Tasks screen were folded into the Inbox (#24 to #27); `/inbox`, `/today`, `/tasks` redirect home. From 1024px a side nav replaces the bottom tabs. Dark theme is near black; dropdowns are the shared Radix `Select`. Brand: acorn icon in `docs/brand`, rendered by `apps/web/scripts/render-brand.mjs`.

## 3. Decisions

### Identity

- **Rename everything to Wisp in the first slice**: repo (`amiralibg/wisp`), packages (`@wisp/*`), Docker images, env names where they say nutstash, docs, UI and bot strings. The Telegram bot _username_ stays; its display name changes. Owner does by hand: rename the GitHub repo, the bot display name in @BotFather. The old GHCR image names get a final v0.1.x with a notice pointing to the new ones.
- Wordmark **wisp** (lowercase); "Wisp" in running text.
- New visuals in `brand/` (SVG sources, a script exports PNG/ICNS/ICO): app icons (macOS, Windows, Linux), PWA icons + maskable + Apple touch, favicon, menu bar template icon and tray icons, bot avatar, wordmark, GitHub social preview, README header, new canvas screenshots (end of Phase 3). **Show the owner several mark options before choosing.** Starting direction: a single freehand wisp stroke that thins to nothing (large sizes), with a dot-and-fading-trail variant for tiny sizes.
- Domains checked 2026-12-06: `wisp.page` and `wispbrain.app` looked free; `wisp.app` and similar are taken. Not needed for self-hosting.

### Product

- Open source, self-hostable, **multi-user** as today.
- **Auth**: owner email + password from env (argon2id hash, rate-limited), same JWT cookie. Telegram login and the bot are optional, on when `TELEGRAM_BOT_TOKEN` is set. Desktop uses **device pairing** (Settings → Add a device shows a code → long-lived bearer token stored in the OS keychain).
- **Telegram**: the bot is for **capture** plus `/now` (pocket brief from the same rule-based brief: the one thing, Now items with Done / +1h, later today, "N going quiet"), `/start` (timezone), `/help`, and a menu button that opens the canvas in the browser. **Mini App dropped.** Old commands `/today`, `/plan`, rituals, area/project buttons are retired.
- **Capture upgrades** (bot, share target, desktop): `@time` and `remember:` work; photos → image items; voice → transcribed with a Whisper-compatible API when configured, else a playable voice item; links → link previews (Add menu "Link" goes live); forwards keep the source link; reply says where it landed with Undo and "Make it a task"; a burst of messages within ~2 min becomes one block.
- **Captures land** as new blocks in the `# Inbox` loop, newest on top. A capture with an `@time` that reads like a task arrives as `[ ]`.
- **One infinite canvas per user.** Projects are loops. (The model allows more documents later.)
- **Text item = a block** of lines (as in the prototype). Each **task line has a stable id** carrying its own touched time, due, snooze and postpone history.
- **Fading**: a block fades as a whole by its latest touch (2 days → 7 days). A stale task line inside a fresh block also loses contrast on its own (no blur), and appears in "Going quiet".
- **The one thing** is today's focus: it clears at 4am local, and the brief offers "Yesterday's one thing: X — again?".
- **Let go** moves the item to a "Let go" archive, out of the canvas, searchable and restorable, purged after 30 days.
- **⌘K / Ctrl+K search** over all canvas lines and the archive; Enter flies to it, archived hits offer Restore.
- **`@tokens`**: the fixed list (`@3pm @14:30 @today @tonight @tomorrow @fri`) plus `@fri 14:30` and `@dec 18`; anything else tries chrono-node, then AI (fast model) if on, else shows dimmed with a "?" chip to pick a time.
- **"Moved N times"** counts postponements (+1h, Keep, editing `@time` later), not drags.
- **RTL-ready**: per-line `dir="auto"`, `[ ]` accepted at the start of RTL lines, strings via i18n.
- **Export**: zip with canvas JSON, Markdown (one file per loop, tasks as `- [ ]`), memory, images.
- **Memory** lives in the canvas document (an app-owned map next to the engine's items), mirrored by the server into `memory_entries` for AI.
- **AI**: provider stays switchable. Two slots, `AI_MODEL_SMART` (default `claude-sonnet-5-5`: brief lines, notes beside items, patterns) and `AI_MODEL_FAST` (default `claude-haiku-5-5`: "start here" first step under 5 min, fuzzy dates). Server-side only. The **AI brief** is a separate per-user toggle, **off by default**; `docs/ai-providers.md` is rewritten to say exactly what it sends (memory + a canvas summary: lines, due times, loop names, ages; never images, names or Telegram ID). Regenerate on open, at most every 30 min; cap 200 AI calls/user/day (env). The rule-based brief works fully without AI.
- **Notifications** (Now items and timer ends only): web push and/or Telegram message, chosen in Settings; quiet hours respected; never the same reminder twice on one channel. Telegram reminders carry Done / +1h.
- **Phone**: the installed PWA, full editing. Inside Phase 2 the order is read-and-tick first, then full editing (touch pan/zoom, write, ink with finger or Pencil, compact toolbar, brief as bottom sheet).
- **Theme**: dark always unless light is picked in Settings (system setting ignored).
- **Colours**: black `#000`, faint dot grid, one accent periwinkle `#8d9aff`, "hot" a warm **amber/orange** (no red, kept from v0.1.0's "never red" rule). Geist everywhere. Glass panels (blur 34px, saturate 180%, hairline border, thin top highlight). No gradients, no coloured side borders, nothing on the canvas casts a shadow.

### Tech

- Keep **Hono** (the brief said Express).
- Keep Drizzle, pg-boss worker, `packages/ai`, timezone helpers and chrono-node from `shared`.
- **Own engine** in `packages/canvas-core` and `packages/canvas-react`, strict boundaries (section 5). Snapping/alignment guides and keyboard navigation between items are built after Phase 2; performance structure and budgets are Phase 1.
- **Sync**: HTTP + SSE first (works through the existing nginx/Dokploy). The engine's sync adapter allows a WebSocket provider later. The server recomputes reminders within ~10 s of any change; JSON snapshots for AI and backups are periodic.
- **Perf gates**: CI fails on a >15 % regression against a committed baseline; absolute budgets are measured on the owner's M1 Air and recorded in the log.
- **Desktop**: Tauri v2, macOS + Windows + Linux built in CI, unsigned. Bundles the web build, asks for the server URL on first run, works offline from IndexedDB, pairs for auth. Global quick capture **⌃⌥Space** (macOS) / **Ctrl+Alt+Space**, configurable. Launch at login off, offered once after the first capture. Closing keeps it in the menu bar / tray. Menu bar shows the one thing and the Now count.
- **Desktop title bar**, following the owner's Marky app (`/Volumes/Fortress of Solitude/Programming/Git/marky`: `TitleBar.jsx`, `utils/platform.js`, `main.rs`): macOS `titleBarStyle: "Overlay"`, `hiddenTitle`, native traffic lights in an empty unified toolbar (52px row, 80px inset); Windows/Linux `set_decorations(false)` with our own minimise/maximise/close (Windows and GNOME styling); `startDragging` on mousedown, double-click maximises, `data-no-drag` on controls, `<html data-platform>`, no-op fallback in a browser. For Wisp: **no visible bar**: the canvas runs under a transparent drag strip (52px macOS, 48px elsewhere) that shows the one thing as a quiet centred label; floating panels start below it; Windows/Linux buttons are small glass controls top right. **No window translucency** (skip `window-vibrancy` and `macOSPrivateApi`).

## 4. Keep, migrate, drop

**Keep**: monorepo tooling, CI/release workflows, Docker images and compose, backup script, Dokploy setup, Hono API, Drizzle and `migrate` service, pg-boss worker, `packages/ai`, timezone and date helpers, the web app's TanStack Query + fetch wrapper + session hooks + Settings + i18n + ErrorBoundary/Toast + Radix `Select` + `Sheet`, bot capture.

**Migrate**: `items`, `projects`, `project_notes`, `areas` → canvas (section 6).

**Drop at v0.2.0**: the Inbox and Projects pages with their task editor, split sheet and date picker, the side nav and bottom tabs, Mini App code, rituals (`day_plans`, `ritual_logs`), `/today` `/plan`, keyword classifier and `triage_words`, the old amber/Inter look and the acorn icon. Old tables stay read-only for one release, then a migration drops them.

## 5. Repository layout and boundaries

```
packages/
  canvas-core/        engine, framework-agnostic. Runtime deps: yjs, perfect-freehand, rbush
  canvas-react/       React bindings. Peer deps: react, @wisp/canvas-core
  shared/             domain: line parser, @time, fade, brief, notes, memory rules, legacy migration, search
  db/  ai/            existing
apps/
  web/                the app (canvas at /canvas, then /), PWA
  api/                Hono API + worker: sync, blobs, push, AI
  canvas-playground/  engine demo, stress mode, Playwright perf tests
  desktop/            Tauri v2
brand/                icon and wordmark sources + export script
```

- `canvas-core` imports nothing from the repo; `canvas-react` imports only `canvas-core`; `shared` never imports the engine. Enforced by ESLint `no-restricted-imports` and a CI check. The app glues them in `apps/web/src/canvas/`.
- Engine packages: tsdown → ESM + `.d.ts`, `sideEffects: false`, TSDoc, own README / CHANGELOG / LICENSE (MIT) / examples / tests. Names stay `@wisp/canvas-*` until publishing, when the engine gets its own neutral name.
- `size-limit`: core + react < 40 KB gzipped, excluding Yjs.

## 6. Engine design

### Document (Yjs)

```
Y.Doc
├─ meta: Y.Map    { schemaVersion, createdAt }
├─ items: Y.Map<id, Y.Map>
│    { type, x, y, w, h, rotation, scale,
│      z: string,        // fractional index
│      data: Y.Map,      // owned by the item type (may hold Y.Text / Y.Array)
│      meta: Y.Map }     // owned by the host app, never read by the engine
└─ app-owned top-level maps are allowed (Wisp: memory, archive, oneThing)
```

- Ink strokes are items of the built-in `ink` type rendered in the SVG layer; points RDP-simplified, delta-encoded fixed-point in a `Uint8Array`.
- Hand-drawn shapes (rectangle, ellipse, arrow; v0.4) are `ink` items whose data also carries `shape: { kind, seed, from, to, start?, end? }`. The engine generates their jittered points from that record (`shapePoints`), redraws them on resize so the wobble stays pen-sized, and keeps arrows bound to items. They stay ink, so layer, hit test, erasing, box resize and Wisp's loops need no special case.
- Images: the doc holds only blob refs (`{ id, w, h, variants: [{ px, key }] }`); bytes in a `BlobStore` adapter (IndexedDB locally, `/api/blobs` on the server). Variants 256 / 1024 / original ≤ 2560px, decoded off the main thread.
- Camera is not in the doc: in memory, persisted debounced to a `CameraStore` (localStorage default).

### Rendering, culling, LOD

- One world layer, single `translate3d() scale()` written in rAF only when the camera changed. SVG ink layer + DOM item layer; items positioned with their own `translate3d`. Screen-space overlays (selection, marquee, guides, live stroke) outside the world.
- `contain: layout paint style` on items; `content-visibility` where safe; `will-change` only on the world layer and the dragged item.
- rbush index; visible set = viewport + 50 % margin; mount/unmount diffed in rAF batches capped at ~4 ms.
- LOD by screen scale with hysteresis: `full` (≥ 0.5), `simple` (0.2–0.5: headings only, smallest image variant, no notes), `block` (< 0.2: engine-drawn rects, no item DOM).

### Item-type registry

```ts
interface ItemType<D extends object, R = unknown> {
  type: string;
  version: number;
  schema: Validator<D>; // standard-schema compatible (zod works)
  layer?: "dom" | "ink";
  create(init: Partial<D>): D;
  migrate?(data: unknown, fromVersion: number): D;
  bounds(item: ItemSnapshot<D>, measured?: Size): Box;
  measure?: "auto" | "none";
  render: R;
  lod?: { simple?: R; block?: false };
  open?(ctx: ItemContext<D>): void;
  actions?: Record<string, (ctx: ItemContext<D>, arg?: unknown) => void>;
  hitTest?(item: ItemSnapshot<D>, p: Point, tolerance: number): boolean;
  resize?: "scale" | "box" | "none";
  clipboard?: { toText?(d: D): string; toHtml?(d: D): string };
}
```

Unknown types are kept untouched, skipped by rendering and indexing, reported once via `editor.on("unknownType")`.

### Editor API

```ts
const editor = createEditor({ doc?, types, tools, persistence?, blobs?, camera? });
editor.camera     // get, set, panBy, zoomAt, fit, animateTo, subscribe
editor.store      // get, query(box), all, transact, create, update, delete, subscribeItem, subscribe
editor.selection  // ids, set, add, clear, subscribe
editor.tools      // register, set, current, subscribe
editor.history    // undo, redo, canUndo, group, stopCapturing
editor.clipboard  // copy, cut, paste, duplicate (in-app + system, images included)
editor.commands   // nudge, bringToFront, sendToBack, zoomToItem, fitContent
editor.snapping   // after Phase 2
editor.hitTest / screenToWorld / worldToScreen
editor.on("change" | "unknownType" | "strokeCommit" | "itemCreate" | "itemDelete" | "hold", cb)
editor.mount(el) / editor.destroy()
```

App hooks: `strokeCommit` (Wisp decides closed loop → area), item `meta`, `decorate(id) → { opacity, filter, transform, className }` (fading, spotlight), an overlay slot beside items (notes), `hold` (long press 550ms → the one thing).

### Tools, input, undo, a11y

- Tool = state machine definition (`idle → pointing → dragging | drawing | erasing | marquee | panning`). Core: Select, Draw, Erase, Pan. Shift+drag draws from any tool. Wisp adds Write and Task.
- Pointer Events, `getCoalescedEvents()` for ink, pressure to perfect-freehand. In-house gestures (no @use-gesture): pinch, Safari gesture events, ctrl+wheel zoom at cursor, wheel pan, Alt+wheel resizes the item under the cursor, space/middle-drag pans.
- `Y.UndoManager`, local origin only; one drag / marquee move / erase sweep = one step; typing grouped by 600ms pause.
- Focusable items, visible focus, `role="application"` + `aria-roledescription="canvas"`, labels from item types, live region; `prefers-reduced-motion` respected.

### Budgets (acceptance criteria)

| Budget                                                              | Measured by                                                           |
| ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 60 fps (120 on ProMotion) pan/zoom with 5,000 items + 2,000 strokes | Playwright scripted pan/zoom, rAF probe + CDP tracing, p95 frame time |
| Drag one item < 4 ms scripting/frame                                | Same harness during a drag                                            |
| Open 5,000 items from IndexedDB < 300 ms to first paint             | Playground seeded y-indexeddb, `performance.mark`                     |
| core + react < 40 KB gz excluding Yjs                               | `size-limit` in CI                                                    |
| Zero React commits during pan/zoom                                  | Profiler counter in the perf test                                     |

## 7. Legacy data → canvas

A pure function `legacyToCanvas(exportJson, opts)` in `shared`, fed by the existing `GET /api/export`. Phase 2 runs it client-side ("Import from nutstash"); v0.2.0 runs it server-side for every user, guarded by `canvas_migrated_at`. Deterministic layout, snapshot-tested.

| Old                               | Canvas                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| Area "Inbox"                      | `# Inbox` loop at the origin                                                                     |
| Other areas                       | loops with `# Area` headings on a grid                                                           |
| Active/paused project             | smaller loop inside its area, `# Project` heading; done projects skipped                         |
| Latest project note               | text block `left off: …` under the heading                                                       |
| Open items                        | `[ ]` lines, one block per project (or area)                                                     |
| `firstStep`                       | indented `  → step` line                                                                         |
| `dueAt`                           | `@14:30` (same day), `@fri 14:30` (within 6 days), `@dec 18` (later); past soft dates → `@today` |
| Sub-tasks                         | indented `[ ]` lines                                                                             |
| Done in the last 7 days           | `[x]` lines; older done and dropped items not placed                                             |
| `updatedAt`                       | line/block `touched` (old items start faded)                                                     |
| energy, estimate, tags, skipCount | line metadata; `skipCount ≥ 3` seeds the postpone counter                                        |
| Settings                          | memory seeds (sharp hours from `morningAt`, quiet hours)                                         |

## 8. Server additions

- `canvas_docs (id, user_id, snapshot_json, snapshot_at, state_vector)`, `canvas_updates (doc_id, seq, update bytea, created_at)`; append on write, compact past 500 updates or nightly; snapshot JSON (parsed lines, no Yjs) every 5 minutes of activity.
- Sync: `POST /api/canvas/:id/updates`, `GET /api/canvas/:id?since=<stateVector>`, `GET /api/canvas/:id/events` (SSE). Cookie or bearer auth.
- `blobs` on a volume (`/api/blobs/:key`), included in backups.
- Tables: `memory_entries` (mirror), `reminders` (derived, recomputed ≤ 10 s after changes), `push_subscriptions`, `notification_prefs`, `devices` (pairing, bearer tokens), `ai_cache`, `ai_usage`.
- Capture path: server loads the user's Y.Doc, adds the block to Inbox, stores the update; used by the bot, the share target and desktop capture.

## 9. Phases

0. **Rename to Wisp** (first slice) and brand options for the owner to pick.
1. **Engine core**: packages and boundaries, camera, store + registry, culling + LOD, Select/marquee/move/resize/nudge/z-order, ink + Draw/Erase, undo, clipboard, fit/zoom-to-item, a11y basics, playground stress mode, Playwright perf suite and baselines.
2. **Wisp canvas at `/canvas`**: parser and `@time`, text/task/heading blocks with stable line ids, `remember:` fly-in, image, loop, timer; Write/Task tools, Add menu with Coming soon, toolbar, hints, tips; the look; fading, the one thing, reward pill; ⌘K search; Let go archive; y-indexeddb; legacy import; phone layout. Then snapping, guides, keyboard navigation.
3. **Brief and notes beside items**, rule-based, with dev controls. New README screenshots.
4. **Server**: sync, blobs, snapshots, reminders, owner login, pairing, capture path, bot capture upgrades and `/now`, deploy. Then **v0.2.0**: canvas at `/`, server-side migration for all users, old pages and Mini App removed.
5. **AI brain**: AI brief toggle, brief lines and notes, "start here", fuzzy dates, patterns, caching and caps, `ai-providers.md` rewrite.
6. **Quick capture**: PWA share target, then the Tauri app (title bar, hotkey capture window, menu bar/tray, launch at login, pairing).
7. **Notifications**: web push and Telegram for Now items and timer ends.
