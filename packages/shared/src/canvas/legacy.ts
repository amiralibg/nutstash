import { localDate } from "../triage/time.js";
import { addDays, DAY, localClock } from "./day.js";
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

const LINE_H = 27;
const BLOCK_W = 380;
const PAD = 60;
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

const blockHeight = (lines: number) => lines * LINE_H + 10;

/**
 * Lays out a v0.1 export as a canvas, deterministically: the Inbox loop at the origin,
 * other areas on a grid, active and paused projects as smaller loops inside their area,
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
  const COLS = 3;
  const CELL_W = 1500,
    CELL_H = 1100;
  let hue = 0;

  // Items with no area at all go to the Inbox loop.
  const orphan = (i: LegacyExport["items"][number]) =>
    i.areaId === null || !areas.some((a) => a.id === i.areaId);

  ordered.forEach((area, idx) => {
    const col = idx % COLS,
      row = Math.floor(idx / COLS);
    const ox = col * CELL_W,
      oy = row * CELL_H;
    const areaTouched: number[] = [];
    const x = ox + PAD;
    let y = oy + PAD;
    const heading: CanvasBlock = {
      id: `legacy-area-${area.id}`,
      x,
      y,
      scale: 1,
      lines: [
        {
          id: `legacy-area-h-${area.id}`,
          text: `# ${area.name}`,
          created: now,
          touched: now,
          postpones: 0,
        },
      ],
    };
    blocks.push(heading);
    y += 70;

    const own = topLevel(
      (i) => i.projectId === null && (i.areaId === area.id || (area === inbox && orphan(i))),
    );
    if (own.length) {
      const lines = own.flatMap((i) => lineFor(i, 0));
      blocks.push({ id: `legacy-area-items-${area.id}`, x, y, scale: 1, lines });
      lines.forEach((l) => areaTouched.push(l.touched));
      y += blockHeight(lines.length) + 40;
    }

    const projects = data.projects
      .filter((p) => p.areaId === area.id && p.status !== "done")
      .sort((a, b) => a.id - b.id);
    let px = x,
      py = y;
    let rowH = 0;
    for (const p of projects) {
      const lines = topLevel((i) => i.projectId === p.id).flatMap((i) => lineFor(i, 0));
      const note = data.projectNotes
        .filter((n) => n.projectId === p.id)
        .sort((a, b) => t(b.createdAt) - t(a.createdAt))[0];
      const h =
        70 + (note ? blockHeight(1) + 16 : 0) + blockHeight(Math.max(lines.length, 1)) + PAD;
      const w = BLOCK_W + 2 * PAD;
      if (px + w > ox + CELL_W - PAD) {
        px = x;
        py += rowH + 40;
        rowH = 0;
      }
      let by = py + PAD / 2;
      blocks.push({
        id: `legacy-project-${p.id}`,
        x: px + PAD / 2,
        y: by,
        scale: 0.8,
        lines: [
          {
            id: `legacy-project-h-${p.id}`,
            text: `# ${p.name}`,
            created: now,
            touched: now,
            postpones: 0,
          },
        ],
      });
      by += 56;
      if (note) {
        const touched = t(note.createdAt);
        blocks.push({
          id: `legacy-note-${p.id}`,
          x: px + PAD / 2,
          y: by,
          scale: 0.85,
          lines: [
            {
              id: `legacy-note-${note.id}`,
              text: `left off: ${note.body.split("\n")[0]}`,
              created: touched,
              touched,
              postpones: 0,
            },
          ],
        });
        by += blockHeight(1) + 16;
      }
      if (lines.length)
        blocks.push({
          id: `legacy-project-items-${p.id}`,
          x: px + PAD / 2,
          y: by,
          scale: 1,
          lines,
        });
      const touchedP = Math.max(0, ...lines.map((l) => l.touched));
      loops.push({
        id: `legacy-loop-project-${p.id}`,
        name: p.name,
        x: px,
        y: py,
        w,
        h,
        hue: LOOP_HUES[hue++ % LOOP_HUES.length]!,
        touched: touchedP || now,
      });
      areaTouched.push(touchedP);
      px += w + 40;
      rowH = Math.max(rowH, h);
    }
    const bottom = Math.max(py + rowH, y) + PAD;
    loops.push({
      id: `legacy-loop-area-${area.id}`,
      name: area.name,
      x: ox,
      y: oy,
      w: CELL_W - 100,
      h: Math.max(400, bottom - oy),
      hue: LOOP_HUES[hue++ % LOOP_HUES.length]!,
      touched: Math.max(now, ...areaTouched),
    });
  });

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
