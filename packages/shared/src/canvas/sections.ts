import {
  estimateTextSize,
  growOutlineToFit,
  inPolygon,
  LOOP_PAD,
  unionBoxes,
  type Box,
} from "./layout.js";
import { parseLine, type LineRecord } from "./lines.js";

/**
 * Sections: the loops on a canvas (hand-drawn, rectangles, ellipses) read as areas and
 * projects. A loop is named by its own topmost `# heading`; a loop inside another is a
 * project of it. Tasks belong to the innermost section around them, and live in its list,
 * the topmost text block directly inside it.
 *
 * Everything here is pure: it reads a plain snapshot of the canvas and returns operations,
 * which the server applies to the Yjs document and the canvas applies through its store, so
 * both move tasks the same way.
 */

interface Pt {
  x: number;
  y: number;
}

/** What the planners need to know about an item. */
export interface DocItem {
  id: string;
  type: string;
  x: number;
  y: number;
  /** The item's box: measured on the canvas, estimated on the server. */
  box: Box;
  /** Text items: their lines. */
  lines?: readonly LineRecord[];
  /** Loops: their outline in world points. */
  outline?: readonly Pt[];
}

export interface Section {
  id: string;
  name: string;
  parent: string | null;
  /** Names from the outermost section in, e.g. ["Work", "Landing page"]. */
  path: string[];
  outline: readonly Pt[];
  box: Box;
}

/** Changes to make, in order. */
export type SectionOp =
  | { op: "lines"; id: string; lines: LineRecord[] }
  | { op: "create"; x: number; y: number; lines: LineRecord[] }
  | { op: "move"; id: string; dy: number }
  | { op: "outline"; id: string; points: Pt[] }
  | { op: "delete"; id: string };

const area = (b: Box) => b.w * b.h;
const center = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const corner = (b: Box): Pt => ({ x: b.x + 8, y: b.y + 8 });
const isHeading = (l: LineRecord) => parseLine(l.text).kind === "heading";

/** The innermost loop around a point, other than `skip`. */
function innermost(loops: readonly DocItem[], p: Pt, skip?: string): DocItem | null {
  let best: DocItem | null = null;
  for (const l of loops) {
    if (l.id === skip || !l.outline || !inPolygon(p, l.outline)) continue;
    if (!best || area(l.box) < area(best.box)) best = l;
  }
  return best;
}

/** Every named loop as a section, outermost first. */
export function sectionsOf(items: readonly DocItem[]): Section[] {
  const loops = items.filter((it) => it.outline && it.outline.length > 2);
  const names = new Map<string, { name: string; y: number }>();
  for (const it of items) {
    const h = it.lines?.find(isHeading);
    if (!h) continue;
    const home = innermost(loops, corner(it.box));
    if (!home) continue;
    const prev = names.get(home.id);
    if (!prev || it.y < prev.y)
      names.set(home.id, { name: parseLine(h.text).body.trim(), y: it.y });
  }
  // The smallest bigger loop around a loop's centre (never a smaller one, so no cycles).
  const parentOf = (l: DocItem) =>
    innermost(
      loops.filter((x) => area(x.box) > area(l.box)),
      center(l.box),
      l.id,
    )?.id ?? null;
  const out: Section[] = [];
  for (const l of [...loops].sort((a, b) => area(b.box) - area(a.box))) {
    const name = names.get(l.id)?.name;
    if (!name) continue;
    let parent = parentOf(l);
    // A parent without a name doesn't count: look further out.
    while (parent && !names.has(parent)) {
      const p = loops.find((x) => x.id === parent)!;
      parent = parentOf(p);
    }
    const path = [...(out.find((s) => s.id === parent)?.path ?? []), name];
    out.push({ id: l.id, name, parent, path, outline: l.outline!, box: l.box });
  }
  return out;
}

/** The section an item sits in (by its top-left), if any. */
export function sectionOf(
  items: readonly DocItem[],
  sections: readonly Section[],
  itemId: string,
): Section | null {
  const it = items.find((x) => x.id === itemId);
  if (!it) return null;
  let best: Section | null = null;
  for (const s of sections) {
    if (s.id === itemId || !inPolygon(corner(it.box), s.outline)) continue;
    if (!best || area(s.box) < area(best.box)) best = s;
  }
  return best;
}

/**
 * Finds a section by what someone typed: exact name first, then a name starting with it,
 * then one containing it (case and spaces ignored). `within` narrows to one area's projects.
 */
export function findSection(
  sections: readonly Section[],
  query: string,
  within?: Section | null,
): Section | null {
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  const q = norm(query);
  if (!q) return null;
  const under = (x: Section): boolean => {
    for (let p = x.parent; p; p = sections.find((y) => y.id === p)?.parent ?? null)
      if (p === within?.id) return true;
    return false;
  };
  const pool = within ? sections.filter(under) : sections;
  return (
    pool.find((s) => norm(s.name) === q) ??
    pool.find((s) => norm(s.name).startsWith(q)) ??
    pool.find((s) => norm(s.name).includes(q)) ??
    null
  );
}

/** Everything inside a section, nested sections and their contents included. */
function inside(items: readonly DocItem[], s: Section): DocItem[] {
  return items.filter((it) => it.id !== s.id && inPolygon(corner(it.box), s.outline));
}

/** A section's list: the topmost text block directly in it (not in a project inside it). */
export function listOf(
  items: readonly DocItem[],
  sections: readonly Section[],
  s: Section,
): DocItem | null {
  let best: DocItem | null = null;
  for (const it of inside(items, s)) {
    if (it.type !== "text" || !it.lines?.length) continue;
    if (sectionOf(items, sections, it.id)?.id !== s.id) continue;
    // A heading alone names the section; it isn't its list.
    if (it.lines.every(isHeading)) continue;
    if (!best || it.y < best.y) best = it;
  }
  return best;
}

/**
 * Adds lines to a section's list (at the top, or at the end), making a list under its
 * heading when it has none. What sits below moves down by however much the list grew, and
 * the section (and the sections around it) grow to fit.
 */
export function planAddLines(
  items: readonly DocItem[],
  sectionId: string,
  lines: readonly LineRecord[],
  opts: { top?: boolean } = {},
): SectionOp[] {
  const sections = sectionsOf(items);
  const s = sections.find((x) => x.id === sectionId);
  if (!s || !lines.length) return [];
  const ops: SectionOp[] = [];
  const list = listOf(items, sections, s);
  const within = inside(items, s);
  let changed: Box;
  let below: number;
  let grew: number;
  if (list) {
    const old = list.lines ?? [];
    const at = opts.top ? (old[0] && isHeading(old[0]) ? 1 : 0) : old.length;
    const next = [...old.slice(0, at), ...lines, ...old.slice(at)];
    ops.push({ op: "lines", id: list.id, lines: next });
    grew = Math.max(0, estimateTextSize(next).h - estimateTextSize(old).h);
    below = list.y;
    changed = { ...list.box, h: list.box.h + grew };
  } else {
    // Under the heading, or at the top of the section.
    const heading = within
      .filter((it) => it.type === "text" && it.lines?.some(isHeading))
      .sort((a, b) => a.y - b.y)[0];
    const x = heading ? heading.x : s.box.x + LOOP_PAD;
    const y = heading ? heading.box.y + heading.box.h + 16 : s.box.y + LOOP_PAD;
    const size = estimateTextSize(lines);
    ops.push({ op: "create", x, y, lines: [...lines] });
    grew = size.h + 24;
    below = y - 1;
    changed = { x, y, ...size };
  }
  // Make room: everything in the section below the list moves down.
  const moved: Box[] = [changed];
  for (const it of within) {
    if (it.id === list?.id || it.y <= below) continue;
    if (grew > 0) ops.push({ op: "move", id: it.id, dy: grew });
    moved.push({ ...it.box, y: it.box.y + grew });
  }
  ops.push(...growChain(sections, s, unionBoxes(moved)!));
  return ops;
}

/** Grows a section to hold `content`, then each section around it to hold the one inside. */
function growChain(sections: readonly Section[], s: Section, content: Box): SectionOp[] {
  const ops: SectionOp[] = [];
  let cur: Section | undefined = s;
  let need = content;
  while (cur) {
    const grown = growOutlineToFit(cur.outline, need, 24);
    if (!grown) break;
    ops.push({ op: "outline", id: cur.id, points: grown });
    const xs = grown.map((p) => p.x),
      ys = grown.map((p) => p.y);
    need = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      w: Math.max(...xs) - Math.min(...xs),
      h: Math.max(...ys) - Math.min(...ys),
    };
    cur = sections.find((x) => x.id === cur!.parent);
  }
  return ops;
}

/** Takes lines out of a block; the block goes when nothing is left. */
export function planRemoveLines(
  items: readonly DocItem[],
  itemId: string,
  lineIds: readonly string[],
): SectionOp[] {
  const it = items.find((x) => x.id === itemId);
  if (!it?.lines) return [];
  const keep = it.lines.filter((l) => !lineIds.includes(l.id));
  if (keep.length === it.lines.length) return [];
  return keep.some((l) => l.text.trim())
    ? [{ op: "lines", id: itemId, lines: keep }]
    : [{ op: "delete", id: itemId }];
}

/**
 * Moves lines (a task and the steps and sub-tasks under it) to the top of another
 * section's list. Their ids and history go with them.
 */
export function planMoveLines(
  items: readonly DocItem[],
  fromItem: string,
  lineIds: readonly string[],
  toSection: string,
): SectionOp[] {
  const it = items.find((x) => x.id === fromItem);
  const lines = it?.lines?.filter((l) => lineIds.includes(l.id)) ?? [];
  if (!lines.length) return [];
  // Taken out first, so a move within the same block doesn't count the lines twice.
  const removed = planRemoveLines(items, fromItem, lineIds);
  const after = items
    .map((x) => {
      if (x.id !== fromItem) return x;
      const op = removed[0];
      if (op?.op === "delete") return null;
      return op?.op === "lines" ? { ...x, lines: op.lines } : x;
    })
    .filter((x): x is DocItem => !!x);
  return [...removed, ...planAddLines(after, toSection, lines, { top: true })];
}

/** A task line with the indented lines under it (its steps and sub-tasks). */
export function taskWithChildren(lines: readonly LineRecord[], lineId: string): string[] {
  const i = lines.findIndex((l) => l.id === lineId);
  if (i < 0) return [];
  const indent = parseLine(lines[i]!.text).indent;
  const out = [lineId];
  for (let k = i + 1; k < lines.length; k++) {
    const p = parseLine(lines[k]!.text);
    if (!lines[k]!.text.trim() || p.indent <= indent) break;
    out.push(lines[k]!.id);
  }
  return out;
}
