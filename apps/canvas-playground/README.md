# Canvas playground

A bare page for `@wisp/canvas-core` and `@wisp/canvas-react`: two item types (text notes and boxes), ink, the core tools, and a stats line. It is also where the engine's performance suite runs.

```sh
pnpm --filter @wisp/canvas-playground dev     # http://localhost:5180
```

| URL                          | What you get                               |
| ---------------------------- | ------------------------------------------ |
| `/`                          | 60 items and 12 strokes                    |
| `/?stress=5000&strokes=2000` | Stress mode: 5,000 items and 2,000 strokes |
| `/?db=mine`                  | Persists in IndexedDB under `mine`         |
| `&hud=0`                     | Hides the stats line                       |

Keys: `V` select, `D` draw, `E` erase, `H` pan, `F` fit. Shift+drag draws from any tool; space-drag pans.

## Performance suite

```sh
pnpm --filter @wisp/canvas-playground perf          # compare with the baseline
pnpm --filter @wisp/canvas-playground perf:update   # write a new baseline for this machine
PERF_BUDGETS=1 pnpm --filter @wisp/canvas-playground perf   # also check absolute budgets
```

It measures, on a production build in Chromium:

| Metric                        | How                                                         | Budget    |
| ----------------------------- | ----------------------------------------------------------- | --------- |
| `panZoomP95FrameMs`           | rAF deltas while panning and zooming across the board       | 60 fps    |
| `panZoomMainThreadMsPerFrame` | CDP `TaskDuration` over the same run                        | (tracked) |
| `zoomOutP95FrameMs`           | rAF deltas zooming from 1 to 0.06 and back (every LOD)      | 60 fps    |
| `reactCommitsDuringPanZoom`   | React `Profiler` commits while panning inside the margin    | 0         |
| `dragScriptMsPerFrame`        | CDP `ScriptDuration` while dragging one item with the mouse | < 4 ms    |
| `openFromIndexedDbMs`         | `canvas:start` → first frame with items, from y-indexeddb   | < 300 ms  |

Baselines live in `e2e/perf-baseline.json`, one set per environment (`ci`, `local`). The suite fails when a metric is more than 15 % worse than its baseline, plus a small absolute floor for metrics near zero.
