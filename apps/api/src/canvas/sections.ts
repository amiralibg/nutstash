import { inkFromPoints } from "@wisp/canvas-core/headless";
import {
  findSection,
  planAddLines,
  planMoveLines,
  sectionsOf,
  type DocItem,
  type LineRecord,
  type Section,
  type SectionOp,
} from "@wisp/shared";
import type * as Y from "yjs";
import { addItem, inkWorldPoints, linesOf, sizeOf } from "./capture.js";

/**
 * The server's side of sections (see `@wisp/shared` sections): reads a canvas document into
 * the planners' snapshot and applies their operations to it, so the bot moves tasks the way
 * the canvas does.
 */

const items = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>("items");

/** The document as the planners read it. Text sizes are estimated: nothing is rendered here. */
export function docItems(doc: Y.Doc): DocItem[] {
  const out: DocItem[] = [];
  for (const [id, y] of items(doc).entries()) {
    const type = String(y.get("type"));
    const x = Number(y.get("x")),
      yy = Number(y.get("y"));
    const meta = y.get("meta") as Y.Map<unknown> | undefined;
    if (type === "ink") {
      if (meta?.get("loop") !== true) continue;
      const outline = inkWorldPoints(y);
      const xs = outline.map((p) => p.x),
        ys = outline.map((p) => p.y);
      const box = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
      };
      out.push({ id, type, x, y: yy, box, outline });
      continue;
    }
    const size = sizeOf(y);
    out.push({
      id,
      type,
      x,
      y: yy,
      box: { x, y: yy, ...size },
      ...(type === "text" ? { lines: linesOf(y) } : {}),
    });
  }
  return out;
}

/** Applies the planners' operations. New blocks get `meta`. Returns the ids it created. */
export function applyOps(
  doc: Y.Doc,
  ops: readonly SectionOp[],
  meta: Record<string, unknown>,
): string[] {
  const created: string[] = [];
  for (const op of ops) {
    const y = "id" in op ? items(doc).get(op.id) : undefined;
    if (op.op === "create") {
      created.push(
        addItem(doc, { type: "text", x: op.x, y: op.y, data: { lines: op.lines }, meta }),
      );
    } else if (!y) continue;
    else if (op.op === "lines") (y.get("data") as Y.Map<unknown>).set("lines", op.lines);
    else if (op.op === "delete") items(doc).delete(op.id);
    else if (op.op === "move") {
      // Every item moves by its own origin; for ink that's the stroke's top-left.
      y.set("y", Number(y.get("y")) + op.dy);
    } else if (op.op === "outline") {
      const data = y.get("data") as Y.Map<unknown>;
      const ink = inkFromPoints(
        op.points.map((p) => ({ ...p, p: 0.5 })),
        { size: Number(data.get("size") ?? 2.4) * Number(y.get("scale") ?? 1), pressure: false },
      );
      y.set("x", ink.x);
      y.set("y", ink.y);
      y.set("w", ink.w);
      y.set("h", ink.h);
      y.set("scale", 1);
      data.set("size", ink.data.size);
      data.set("points", ink.data.points);
    }
  }
  return created;
}

/** Sections of a document, outermost first. */
export const docSections = (doc: Y.Doc): Section[] => sectionsOf(docItems(doc));

/** The block holding a line now, wherever it moved. */
export function blockWithLine(doc: Y.Doc, lineId: string): string | null {
  for (const [id, y] of items(doc).entries())
    if (y.get("type") === "text" && linesOf(y).some((l) => l.id === lineId)) return id;
  return null;
}

/** Moves lines to the top of a section's list. Returns the block they ended up in. */
export function moveLinesTo(
  doc: Y.Doc,
  lineIds: readonly string[],
  sectionId: string,
): string | null {
  const from = lineIds[0] ? blockWithLine(doc, lineIds[0]) : null;
  if (!from) return null;
  const meta = (items(doc).get(from)?.get("meta") as Y.Map<unknown> | undefined)?.toJSON() ?? {};
  applyOps(doc, planMoveLines(docItems(doc), from, lineIds, sectionId), {
    touched: meta.touched ?? Date.now(),
  });
  return blockWithLine(doc, lineIds[0]!);
}

/** Adds lines to the top of a section's list. Returns the block they're in. */
export function addLinesTo(
  doc: Y.Doc,
  sectionId: string,
  lines: readonly LineRecord[],
  meta: Record<string, unknown>,
): string | null {
  applyOps(doc, planAddLines(docItems(doc), sectionId, lines, { top: true }), meta);
  return lines[0] ? blockWithLine(doc, lines[0].id) : null;
}

/**
 * `#area` and `+project` in a capture, as v0.1 had them: the section they name (a project
 * inside the area when both are given) and the text without them. Tokens that name nothing
 * stay in the text.
 */
export function routeByHints(
  sections: readonly Section[],
  text: string,
): { section: Section | null; text: string } {
  let section: Section | null = null;
  let out = text;
  const area = /(^|\s)#([\p{L}\p{N}_-]+)/u.exec(text);
  const areaSection = area
    ? (findSection(
        sections.filter((s) => !s.parent),
        area[2]!,
      ) ?? findSection(sections, area[2]!))
    : null;
  if (area && areaSection) {
    section = areaSection;
    out = out.replace(area[0], area[1]!);
  }
  const project = /(^|\s)\+([\p{L}\p{N}_-]+)/u.exec(out);
  const projectSection = project
    ? (findSection(sections, project[2]!, section) ??
      (section ? null : findSection(sections, project[2]!)))
    : null;
  if (project && projectSection) {
    section = projectSection;
    out = out.replace(project[0], project[1]!);
  }
  return { section, text: out.replace(/\s{2,}/g, " ").trim() };
}
