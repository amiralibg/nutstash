import { anyObject, defineItemType } from "@wisp/canvas-core";
import type { ItemComponent } from "@wisp/canvas-react";

export interface NoteData {
  text: string;
}

const NoteView: ItemComponent<NoteData> = ({ item }) => (
  <div className="note">{item.data.text}</div>
);
const NoteSimple: ItemComponent<NoteData> = ({ item }) => (
  <div className="note note-simple">{item.data.text.split("\n")[0]}</div>
);

/** Loose text, sized by its content. */
export const noteType = defineItemType<NoteData, ItemComponent<NoteData>>({
  type: "note",
  version: 1,
  schema: anyObject<NoteData>(),
  create: (i) => ({ text: i.text ?? "" }),
  bounds: (it, m) => ({
    x: it.x,
    y: it.y,
    w: (m?.w ?? 180) * it.scale,
    h: (m?.h ?? 54) * it.scale,
  }),
  measure: "auto",
  render: NoteView,
  lod: { simple: NoteSimple },
  label: (it) => it.data.text.split("\n")[0] ?? "Note",
  clipboard: { toText: (d) => d.text },
});

export interface BoxData {
  hue: number;
  label: string;
  /** A frame holds what's inside it (with `?aware=1`). */
  frame?: boolean;
}

const BoxView: ItemComponent<BoxData> = ({ item }) => (
  <div
    className="box"
    style={{
      background: `hsl(${item.data.hue} 60% 55% / .18)`,
      borderColor: `hsl(${item.data.hue} 70% 65% / .5)`,
    }}
  >
    {item.data.label}
  </div>
);

/** A fixed-size box, resized by its corners. */
export const boxType = defineItemType<BoxData, ItemComponent<BoxData>>({
  type: "box",
  version: 1,
  schema: anyObject<BoxData>(),
  create: (i) => ({ hue: i.hue ?? 230, label: i.label ?? "", ...(i.frame ? { frame: true } : {}) }),
  bounds: (it) => ({ x: it.x, y: it.y, w: it.w * it.scale, h: it.h * it.scale }),
  resize: "box",
  render: BoxView,
  label: (it) => it.data.label || "Box",
});
