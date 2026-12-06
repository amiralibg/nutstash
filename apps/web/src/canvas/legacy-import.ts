import { now as clockNow } from "./clock.js";
import type { Editor } from "@wisp/canvas-core";
import { legacyToCanvas, type LegacyExport } from "@wisp/shared";
import { api } from "../lib/api.js";
import type { WispDoc } from "./doc.js";
import { loopItem } from "./loops.js";

/**
 * "Import from Nutstash": reads the v0.1 export of this account and lays it out on the
 * canvas, to the right of anything already there. Runs once per canvas.
 */
export async function importLegacy(editor: Editor, wisp: WispDoc): Promise<number> {
  const data = await api<LegacyExport>("/export");
  const now = clockNow();
  const canvas = legacyToCanvas(data, { now });
  const existing = editor.store.contentBounds();
  const dx = existing ? existing.x + existing.w + 400 : 0;
  const dy = existing ? existing.y : 0;
  const inputs: Parameters<Editor["createItems"]>[0][number][] = [];
  canvas.loops.forEach((l, i) =>
    inputs.push({ ...loopItem(l.x + dx, l.y + dy, l.w, l.h, l.hue, i + 1, l.touched) }),
  );
  for (const b of canvas.blocks) {
    inputs.push({
      type: "text",
      x: b.x + dx,
      y: b.y + dy,
      scale: b.scale,
      data: { lines: b.lines },
      meta: { touched: Math.max(0, ...b.lines.map((l) => l.touched)), legacy: b.id },
    });
  }
  editor.history.group(() => editor.createItems(inputs));
  for (const m of canvas.memory) wisp.remember(m, now);
  wisp.setPref("importedAt", now);
  editor.commands.fitContent();
  return canvas.blocks.reduce((n, b) => n + b.lines.length, 0);
}
