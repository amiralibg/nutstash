import type { Editor, ItemSnapshot } from "@wisp/canvas-core";
import {
  DAY,
  legacyToCanvas,
  LOOP_PAD,
  unionBoxes,
  type Box,
  type CanvasBlock,
  type CanvasLoop,
  type LegacyExport,
} from "@wisp/shared";
import { now as clockNow } from "./clock.js";
import { isLoop, loopItem, loopName } from "./loops.js";
import { boxOf, growLoopTo } from "./tidy.js";
import { newLineId } from "./types/text.js";

/**
 * Example content, to see a filled canvas: a few believable tasks in each of the usual
 * loops. They are ordinary items (edit them, tick them, move them) marked `meta.example`, so
 * "Remove examples" takes away only what is still left of them. The layout comes from the
 * same function that lays out an import, so it has the same room between things.
 */
interface ExampleTask {
  title: string;
  step?: string;
  done?: boolean;
}
interface ExampleArea {
  name: string;
  tasks: ExampleTask[];
  projects?: { name: string; tasks: ExampleTask[] }[];
}

const AREAS: ExampleArea[] = [
  {
    name: "Inbox",
    tasks: [
      { title: "call the dentist @tomorrow" },
      { title: "reply to Sara about the trip" },
      { title: "try a short weekly review on Sundays" },
    ],
  },
  {
    name: "Work",
    tasks: [{ title: "prepare Monday's standup @fri" }],
    projects: [
      {
        name: "Landing page",
        tasks: [
          {
            title: "test and fix the landing page templates @today",
            step: "list the sections that break on phones",
          },
          { title: "write the release notes" },
          { title: "ship the beta", done: true },
        ],
      },
      {
        name: "Wesend",
        tasks: [{ title: "research new content @3pm" }, { title: "draft three post ideas" }],
      },
    ],
  },
  {
    name: "Life",
    tasks: [
      { title: "go out with Aida and the group @tonight" },
      { title: "book flights for March" },
      { title: "renew the passport" },
    ],
  },
  {
    name: "Health",
    tasks: [
      { title: "a 30 minute run @tomorrow" },
      { title: "stretch after lunch" },
      { title: "book a check-up" },
    ],
  },
  {
    name: "Admin",
    tasks: [
      { title: "pay the rent @today" },
      { title: "file November's receipts" },
      { title: "cancel the unused subscription" },
    ],
  },
];

const isExample = (it: ItemSnapshot) => it.meta.example === true;

/** Whether any example item is still on the canvas. */
export function hasExamples(editor: Editor): boolean {
  return editor.store.all().some(isExample);
}

/** The examples as a v0.1 export, so `legacyToCanvas` can lay them out. */
function asExport(now: number): LegacyExport {
  const iso = (t: number) => new Date(t).toISOString();
  const out: LegacyExport = {
    format: "wisp-examples",
    profile: { timezone: "UTC" },
    areas: [],
    projects: [],
    projectNotes: [],
    items: [],
  };
  let id = 1;
  const add = (areaId: number, projectId: number | null, t: ExampleTask) =>
    out.items.push({
      id: id++,
      title: t.title,
      firstStep: t.step ?? null,
      status: t.done ? "done" : "next",
      areaId,
      projectId,
      parentId: null,
      createdAt: iso(now - DAY),
      updatedAt: iso(now),
      doneAt: t.done ? iso(now - DAY / 2) : null,
    });
  AREAS.forEach((a, i) => {
    const areaId = i + 1;
    out.areas.push({ id: areaId, name: a.name, sort: i });
    a.tasks.forEach((t) => add(areaId, null, t));
    for (const p of a.projects ?? []) {
      const projectId = 100 + out.projects.length;
      out.projects.push({ id: projectId, areaId, name: p.name, status: "active" });
      p.tasks.forEach((t) => add(areaId, projectId, t));
    }
  });
  return out;
}

const loopBox = (l: CanvasLoop): Box => ({ x: l.x, y: l.y, w: l.w, h: l.h });

/**
 * Puts the examples on the canvas: into the loops already named Inbox, Work, Life, Health
 * and Admin (under what is in them; the loop grows to fit), and as new loops, in a row to
 * the right of everything, for the names that aren't there. One undo step. Returns how many
 * lines it added.
 */
export function addExamples(editor: Editor): number {
  const t = clockNow();
  const layout = legacyToCanvas(asExport(t), { now: t });
  const named = new Map<string, ItemSnapshot>();
  for (const l of editor.store.all().filter(isLoop)) {
    const n = loopName(editor, l)?.toLowerCase();
    if (n && !named.has(n)) named.set(n, l);
  }
  const content = editor.store.contentBounds();
  // The missing areas keep the grid `legacyToCanvas` gave them, to the right of everything.
  const free = { x: content ? content.x + content.w + 300 : 0, y: content ? content.y : 0 };
  let added = 0;
  let seed = 200;

  editor.history.group(() => {
    AREAS.forEach((area, i) => {
      const areaId = i + 1;
      const areaLoop = layout.loops.find((l) => l.id === `legacy-loop-area-${areaId}`)!;
      const inArea = (b: Box) =>
        b.x >= areaLoop.x &&
        b.y >= areaLoop.y &&
        b.x + b.w <= areaLoop.x + areaLoop.w &&
        b.y + b.h <= areaLoop.y + areaLoop.h;
      const blocks = layout.blocks.filter((b) => inArea({ x: b.x, y: b.y, w: 0, h: 0 }));
      const loops = layout.loops.filter((l) => l !== areaLoop && inArea(loopBox(l)));
      const existing = named.get(area.name.toLowerCase());

      let dx: number, dy: number;
      let keep = (b: CanvasBlock) => !!b;
      if (existing) {
        // Under what the loop holds already, inside its padding; its own heading stays.
        keep = (b) => b.id !== `legacy-area-${areaId}`;
        const kept = [
          ...blocks.filter(keep).map((b) => ({ x: b.x, y: b.y, w: 1, h: 1 })),
          ...loops.map(loopBox),
        ];
        const unit = unionBoxes(kept)!;
        const lb = editor.store.bounds(existing.id)!;
        const inside = editor.store
          .query(lb)
          .filter((id) => id !== existing.id)
          .map((id) => boxOf(editor, id))
          .filter((b): b is Box => !!b && b.x >= lb.x && b.y >= lb.y);
        const bottom = Math.max(lb.y + LOOP_PAD, ...inside.map((b) => b.y + b.h + 28));
        dx = lb.x + LOOP_PAD - unit.x;
        dy = bottom - unit.y;
      } else {
        dx = free.x;
        dy = free.y;
      }

      const placed: Box[] = [];
      for (const l of existing ? loops : [...loops, areaLoop]) {
        const input = loopItem(l.x + dx, l.y + dy, l.w, l.h, l.hue, seed++, t);
        editor.createItems([{ ...input, meta: { ...input.meta, example: true } }]);
        placed.push({ x: l.x + dx, y: l.y + dy, w: l.w, h: l.h });
      }
      for (const b of blocks.filter(keep)) {
        const lines = b.lines.map((l) => ({ ...l, id: newLineId(), legacy: undefined }));
        const [id] = editor.createItems([
          {
            type: "text",
            x: b.x + dx,
            y: b.y + dy,
            scale: b.scale,
            data: { lines },
            meta: { touched: t, created: t, example: true },
          },
        ]);
        added += lines.length;
        const box = id ? boxOf(editor, id) : undefined;
        if (box) placed.push(box);
      }
      if (existing && placed.length)
        growLoopTo(editor, existing, unionBoxes(placed)!, LOOP_PAD - 8);
    });
  });
  return added;
}

/** Takes away the example items still on the canvas (not into Let go: they were never yours). */
export function removeExamples(editor: Editor): number {
  const ids = editor.store
    .all()
    .filter(isExample)
    .map((it) => it.id);
  editor.history.group(() => editor.store.delete(ids));
  return ids.length;
}
