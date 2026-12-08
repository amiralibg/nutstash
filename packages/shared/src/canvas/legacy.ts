import { localDate } from "../triage/time.js";
import { addDays, DAY, localClock } from "./day.js";
import { estimateTextSize, LOOP_PAD, packRows, unionBoxes } from "./layout.js";
import type { LineRecord } from "./lines.js";

/** The parts of a v0.1 export (`GET /api/export`) the migration reads. */
export interface LegacyExport {
  format: string;
  profile: { timezone: string; morningAt?: string; quietStart?: string; quietEnd?: string };
  areas: { id: number; name: string; emoji?: string; sort?: number; archivedAt?: string | null }[];
  projects: { id: number; areaId: number; name: string; status: "active" | "paused" | "done" }[];
  projectNotes: { id: number; projectId: number; body: string; createdAt: string }[];
  items: {
    id: number;
    title: string;
    firstStep?: string | null;
    status: "inbox" | "next" | "doing" | "done" | "dropped";
    areaId: number | null;
    projectId: number | null;
    parentId: number | null;
    energy?: string | null;
    estimateMin?: number | null;
    dueAt?: string | null;
    tags?: string[];
    skipCount?: number;
    createdAt: string;
    updatedAt: string;
    doneAt?: string | null;
  }[];
}

/** A closed loop (area or project) to draw. */
export interface CanvasLoop {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hue: number;
  touched: number;
}

/** A text block to place. */
export interface CanvasBlock {
  id: string;
  x: number;
  y: number;
  scale: number;
  lines: LineRecord[];
}

export interface LegacyCanvas {
  loops: CanvasLoop[];
  blocks: CanvasBlock[];
  /** Memory facts seeded from settings. */
  memory: string[];
}

/** Hues handed to loops in order (the same set the canvas uses for new loops). */
export const LOOP_HUES = [230, 150, 18, 275, 42, 330, 190] as const;

/** Between project loops inside an area, and between an area's parts. */
const GAP = 56;
/** Between an area loop's outline and what is inside it. */
const AREA_PAD = 64;
/** Between area loops. */
const AREA_GAP = 220;
/** Project rows inside an area wrap at about this width. */
const AREA_ROW_W = 1500;
const MIN_PROJECT_W = 320;
const MIN_AREA_W = 640;
const MIN_AREA_H = 360;
const SHORT_DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const SHORT_MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

/** The `@token` for a due time, as v0.2 would write it today. */
export function dueToken(dueAt: number, now: number, timeZone: string): string {
  if (dueAt < now) return "@today";
  const today = localDate(timeZone, new Date(now));
  const date = localDate(timeZone, new Date(dueAt));
  const { h, m } = localClock(timeZone, dueAt);
  const time = `${h}:${String(m).padStart(2, "0")}`;
  // v0.1 stores date-only dues at 23:59; drop the clock for those.
  const dateOnly = h === 23 && m === 59;
  if (date === today) return dateOnly ? "@today" : `@${time}`;
  for (let d = 1; d <= 6; d++) {
    if (addDays(today, d) === date) {
      const wd = SHORT_DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]!;
      return dateOnly ? `@${wd}` : `@${wd} ${time}`;
    }
  }
  const [, mo, dd] = date.split("-").map(Number) as [number, number, number];
  return `@${SHORT_MONTHS[mo - 1]} ${dd}`;
}

/**
 * Lays out a v0.1 export as a canvas, deterministically: the Inbox loop at the origin,
 * other areas on a grid, active and paused projects as smaller loops inside their area,
 * each loop sized from its estimated content plus padding, with no two loops overlapping
 * and clear space between them;
 * open items as `[ ]` lines (one block per project or area), sub-tasks indented, first
 * steps as `→` lines, items done in the last 7 days as `[x]`. Old items start faded.
 */
export function legacyToCanvas(data: LegacyExport, opts: { now: number }): LegacyCanvas {
  const tz = data.profile.timezone || "UTC";
  const now = opts.now;
  const t = (iso: string | null | undefined) => (iso ? Date.parse(iso) : now);
  const loops: CanvasLoop[] = [];
  const blocks: CanvasBlock[] = [];

  const open = (s: string) => s === "inbox" || s === "next" || s === "doing";
  const recentDone = (i: LegacyExport["items"][number]) =>
    i.status === "done" && i.doneAt && now - t(i.doneAt) <= 7 * DAY;
  const placed = data.items.filter((i) => open(i.status) || recentDone(i));
  const byParent = new Map<number, typeof placed>();
  for (const i of placed) {
    if (i.parentId === null) continue;
    const list = byParent.get(i.parentId) ?? [];
    list.push(i);
    byParent.set(i.parentId, list);
  }

  const lineFor = (i: LegacyExport["items"][number], depth: number): LineRecord[] => {
    const indent = "  ".repeat(depth);
    const done = i.status === "done";
    const tok = !done && i.dueAt ? ` ${dueToken(t(i.dueAt), now, tz)}` : "";
    const touched = t(i.updatedAt);
    const out: LineRecord[] = [
      {
        id: `legacy-item-${i.id}`,
        text: `${indent}[${done ? "x" : " "}] ${i.title}${tok}`,
        created: t(i.createdAt),
        touched,
        due: !done && i.dueAt ? Math.max(t(i.dueAt), now - DAY) : null,
        postpones: (i.skipCount ?? 0) >= 3 ? (i.skipCount ?? 0) : 0,
        doneAt: done ? t(i.doneAt) : null,
        snoozeUntil: null,
        legacy: {
          ...(i.energy ? { energy: i.energy } : {}),
          ...(i.estimateMin ? { estimateMin: i.estimateMin } : {}),
          ...(i.tags?.length ? { tags: i.tags } : {}),
        },
      },
    ];
    if (i.firstStep && !done) {
      out.push({
        id: `legacy-step-${i.id}`,
        text: `${indent}  → ${i.firstStep}`,
        created: t(i.createdAt),
        touched,
        postpones: 0,
      });
    }
    for (const c of (byParent.get(i.id) ?? []).sort((a, b) => a.id - b.id))
      out.push(...lineFor(c, depth + 1));
    return out;
  };

  const topLevel = (pred: (i: LegacyExport["items"][number]) => boolean) =>
    placed
      .filter((i) => i.parentId === null && pred(i))
      .sort((a, b) => Number(open(b.status)) - Number(open(a.status)) || a.id - b.id);

  const areas = [...data.areas]
    .filter((a) => !a.archivedAt)
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id - b.id);
  const inbox = areas.find((a) => a.name.toLowerCase() === "inbox");
  const ordered = inbox ? [inbox, ...areas.filter((a) => a !== inbox)] : areas;
  let hue = 0;
  const nextHue = () => LOOP_HUES[hue++ % LOOP_HUES.length]!;

  // Items with no area at all go to the Inbox loop.
  const orphan = (i: LegacyExport["items"][number]) =>
    i.areaId === null || !areas.some((a) => a.id === i.areaId);

  // Everything is laid out at a local origin first, measured, then moved into place.
  interface Unit {
    w: number;
    h: number;
    blocks: CanvasBlock[];
    loops: CanvasLoop[];
  }
  const shift = (u: Unit, dx: number, dy: number) => {
    for (const b of u.blocks) {
      b.x += dx;
      b.y += dy;
    }
    for (const l of u.loops) {
      l.x += dx;
      l.y += dy;
    }
  };
  const block = (id: string, scale: number, lines: LineRecord[], y: number): CanvasBlock => ({
    id,
    x: 0,
    y,
    scale,
    lines,
  });
  const heading = (id: string, name: string): LineRecord => ({
    id,
    text: `# ${name}`,
    created: now,
    touched: now,
    postpones: 0,
  });
  const sizeOf = (b: CanvasBlock) => estimateTextSize(b.lines, b.scale);

  /** A project: heading, the latest note, its items, inside a loop with room to spare. */
  const projectUnit = (p: LegacyExport["projects"][number]): Unit & { touched: number } => {
    const lines = topLevel((i) => i.projectId === p.id).flatMap((i) => lineFor(i, 0));
    const note = data.projectNotes
      .filter((n) => n.projectId === p.id)
      .sort((a, b) => t(b.createdAt) - t(a.createdAt))[0];
    const blocks: CanvasBlock[] = [];
    let y = 0;
    const stack = (b: CanvasBlock, gap: number) => {
      b.y = y;
      blocks.push(b);
      y += sizeOf(b).h + gap;
    };
    stack(
      block(`legacy-project-${p.id}`, 0.8, [heading(`legacy-project-h-${p.id}`, p.name)], 0),
      12,
    );
    if (note) {
      const touched = t(note.createdAt);
      stack(
        block(
          `legacy-note-${p.id}`,
          0.85,
          [
            {
              id: `legacy-note-${note.id}`,
              text: `left off: ${note.body.split("\n")[0]}`,
              created: touched,
              touched,
              postpones: 0,
            },
          ],
          0,
        ),
        14,
      );
    }
    if (lines.length) stack(block(`legacy-project-items-${p.id}`, 1, lines, 0), 0);
    const content = unionBoxes(blocks.map((b) => ({ x: b.x, y: b.y, ...sizeOf(b) })))!;
    const touched = Math.max(0, ...lines.map((l) => l.touched)) || now;
    for (const b of blocks) {
      b.x += LOOP_PAD;
      b.y += LOOP_PAD;
    }
    const w = Math.max(MIN_PROJECT_W, content.w + 2 * LOOP_PAD),
      h = content.h + 2 * LOOP_PAD;
    return {
      w,
      h,
      blocks,
      touched,
      loops: [
        {
          id: `legacy-loop-project-${p.id}`,
          name: p.name,
          x: 0,
          y: 0,
          w,
          h,
          hue: nextHue(),
          touched,
        },
      ],
    };
  };

  /** An area: heading, its own items, then its project loops in rows, all inside one loop. */
  const areaUnit = (area: (typeof areas)[number]): Unit => {
    const blocks: CanvasBlock[] = [];
    const loops: CanvasLoop[] = [];
    const touchedAll: number[] = [];
    const head = block(
      `legacy-area-${area.id}`,
      1,
      [heading(`legacy-area-h-${area.id}`, area.name)],
      0,
    );
    blocks.push(head);
    let y = sizeOf(head).h + 18;
    let w = sizeOf(head).w;
    const own = topLevel(
      (i) => i.projectId === null && (i.areaId === area.id || (area === inbox && orphan(i))),
    );
    if (own.length) {
      const lines = own.flatMap((i) => lineFor(i, 0));
      const b = block(`legacy-area-items-${area.id}`, 1, lines, y);
      blocks.push(b);
      lines.forEach((l) => touchedAll.push(l.touched));
      y += sizeOf(b).h + GAP;
      w = Math.max(w, sizeOf(b).w);
    }
    const projects = data.projects
      .filter((p) => p.areaId === area.id && p.status !== "done")
      .sort((a, b) => a.id - b.id)
      .map(projectUnit);
    if (projects.length) {
      // Rows about as wide as a screen, or as wide as the widest project.
      const packed = packRows(projects, { maxW: AREA_ROW_W, gap: GAP });
      projects.forEach((u, i) => {
        shift(u, packed.at[i]!.x, y + packed.at[i]!.y);
        blocks.push(...u.blocks);
        loops.push(...u.loops);
        touchedAll.push(u.touched);
      });
      y += packed.h;
      w = Math.max(w, packed.w);
    } else if (own.length) y -= GAP;
    for (const b of blocks) {
      b.x += AREA_PAD;
      b.y += AREA_PAD;
    }
    for (const l of loops) {
      l.x += AREA_PAD;
      l.y += AREA_PAD;
    }
    const aw = Math.max(MIN_AREA_W, w + 2 * AREA_PAD),
      ah = Math.max(MIN_AREA_H, y + 2 * AREA_PAD);
    loops.push({
      id: `legacy-loop-area-${area.id}`,
      name: area.name,
      x: 0,
      y: 0,
      w: aw,
      h: ah,
      hue: nextHue(),
      touched: Math.max(now, ...touchedAll),
    });
    return { w: aw, h: ah, blocks, loops };
  };

  // Areas on a grid, three to a row; each column as wide as its widest area, each row as
  // tall as its tallest, with clear space between.
  const units = ordered.map(areaUnit);
  const COLS = 3;
  const colW = Array.from({ length: COLS }, (_, c) =>
    Math.max(0, ...units.filter((_, i) => i % COLS === c).map((u) => u.w)),
  );
  let rowY = 0;
  for (let r = 0; r * COLS < units.length; r++) {
    const row = units.slice(r * COLS, r * COLS + COLS);
    let x = 0;
    row.forEach((u, c) => {
      shift(u, x, rowY);
      blocks.push(...u.blocks);
      loops.push(...u.loops);
      x += colW[c]! + AREA_GAP;
    });
    rowY += Math.max(...row.map((u) => u.h)) + AREA_GAP;
  }

  const memory: string[] = [];
  const morning = data.profile.morningAt?.slice(0, 5);
  if (morning) memory.push(`My day starts around ${morning}`);
  const qs = data.profile.quietStart?.slice(0, 5),
    qe = data.profile.quietEnd?.slice(0, 5);
  if (qs && qe) memory.push(`Quiet hours ${qs}–${qe}: don't ping me`);
  // Areas first so they draw below their projects.
  loops.sort((a, b) => b.w * b.h - a.w * a.h);
  return { loops, blocks, memory };
}
