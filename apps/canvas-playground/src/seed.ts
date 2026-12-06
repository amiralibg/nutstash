import { inkFromPoints, type Editor, type InkPoint } from "@wisp/canvas-core";

/** Small deterministic PRNG so every run seeds the same board. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS =
  "call mom send invoice book dentist renew passport sketch the model buy milk read chapter fix bug water plants plan trip reply to email pay rent".split(
    " ",
  );

/** Grid spacing of seeded items, in world pixels. */
export const SPACING = 260;

/** Seeds `items` text/box items and `strokes` ink strokes on a jittered grid. */
export function seed(editor: Editor, items: number, strokes: number): void {
  const rnd = mulberry32(42);
  const cols = Math.ceil(Math.sqrt(items + strokes));
  const inputs: Parameters<Editor["createItems"]>[0][number][] = [];
  const cell = (i: number) => ({
    x: (i % cols) * SPACING + rnd() * 60,
    y: Math.floor(i / cols) * SPACING + rnd() * 60,
  });
  for (let i = 0; i < items; i++) {
    const { x, y } = cell(i);
    if (i % 7 === 3) {
      inputs.push({
        type: "box",
        x,
        y,
        w: 120 + rnd() * 80,
        h: 80 + rnd() * 60,
        data: { hue: Math.floor(rnd() * 360), label: `box ${i}` },
      });
    } else {
      const n = 1 + Math.floor(rnd() * 3);
      const lines = Array.from({ length: n }, () => {
        const a = WORDS[Math.floor(rnd() * WORDS.length)];
        const b = WORDS[Math.floor(rnd() * WORDS.length)];
        return `${a} ${b}`;
      });
      inputs.push({ type: "note", x, y, data: { text: `#${i} ${lines.join("\n")}` } });
    }
  }
  for (let s = 0; s < strokes; s++) {
    const { x, y } = cell(items + s);
    const pts: InkPoint[] = [];
    const n = 20 + Math.floor(rnd() * 40);
    let px = x,
      py = y,
      a = rnd() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      a += (rnd() - 0.5) * 0.8;
      px += Math.cos(a) * 6;
      py += Math.sin(a) * 6;
      pts.push({ x: px, y: py, p: 0.5 });
    }
    const ink = inkFromPoints(pts, { size: 3, pressure: false });
    inputs.push({ type: "ink", ...ink, data: { ...ink.data } });
  }
  editor.createItems(inputs);
  editor.history.clear();
}
