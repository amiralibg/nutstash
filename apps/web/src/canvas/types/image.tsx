import { now as clockNow } from "../clock.js";
import { defineItemType, type Editor, type Point } from "@wisp/canvas-core";
import type { ItemComponent } from "@wisp/canvas-react";
import { useEffect, useState } from "react";
import { blobUrl, idbBlobStore } from "../blobs.js";
import { anyData } from "./util.js";

/** An image item: the doc holds only blob keys. */
export interface ImageData {
  w: number;
  h: number;
  variants: { px: number; key: string }[];
  /** Small tilt, as if dropped on a desk. */
  rot: number;
  /** One of the four organic corner shapes. */
  shape: number;
  alt: string;
}

const BLOBS = [
  "62% 38% 46% 54% / 60% 44% 56% 40%",
  "40% 60% 70% 30% / 40% 50% 50% 60%",
  "50% 50% 35% 65% / 55% 35% 65% 45%",
  "30% 70% 55% 45% / 45% 60% 40% 55%",
];

const ImageView: ItemComponent<ImageData> = ({ item, lod }) => {
  const want = lod === "full" ? 1024 : 256;
  const v =
    [...item.data.variants].sort((a, b) => a.px - b.px).find((x) => x.px >= want) ??
    item.data.variants.at(-1);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (v) void blobUrl(v.key).then((u) => live && setSrc(u));
    return () => {
      live = false;
    };
  }, [v]);
  return (
    <div
      className="pic"
      style={{
        transform: `rotate(${item.data.rot}deg)`,
        ["--blob" as string]: BLOBS[item.data.shape % 4],
      }}
    >
      {src ? (
        <img src={src} alt={item.data.alt} decoding="async" draggable={false} />
      ) : (
        <div className="pic-wait" />
      )}
    </div>
  );
};

export const imageType = defineItemType<ImageData, ItemComponent<ImageData>>({
  type: "image",
  version: 1,
  schema: anyData<ImageData>(),
  create: (i) => ({
    w: i.w ?? 260,
    h: i.h ?? 180,
    variants: i.variants ?? [],
    rot: i.rot ?? 0,
    shape: i.shape ?? 0,
    alt: i.alt ?? "",
  }),
  bounds: (it) => ({ x: it.x, y: it.y, w: it.w * it.scale, h: it.h * it.scale }),
  resize: "box",
  render: ImageView,
  label: (it) => it.data.alt || "Image",
});

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, (r: WorkerResult) => void>();
type WorkerResult =
  | { id: number; ok: true; width: number; height: number; variants: { px: number; blob: Blob }[] }
  | { id: number; ok: false; error: string };

function process(file: Blob): Promise<WorkerResult> {
  worker ??= new Worker(new URL("../images.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<WorkerResult>) => {
    waiting.get(e.data.id)?.(e.data);
    waiting.delete(e.data.id);
  };
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker?.postMessage({ id, file });
  });
}

/** Makes the 256 / 1024 / original variants off the main thread and stores them. */
export async function prepareImage(
  file: Blob,
): Promise<{ variants: { px: number; key: string }[]; width: number; height: number } | null> {
  const r = await process(file);
  if (!r.ok) return null;
  const variants = await Promise.all(
    r.variants.map(async (v) => ({ px: v.px, key: await idbBlobStore.put(v.blob) })),
  );
  return { variants, width: r.width, height: r.height };
}

/** Stores an image file and adds it to the canvas centred at `at`. */
export async function addImage(editor: Editor, file: File, at: Point): Promise<string | null> {
  const r = await prepareImage(file);
  if (!r) return null;
  const { variants } = r;
  const w = 260;
  const h = Math.round((w * r.height) / r.width);
  const [id] = editor.createItems([
    {
      type: "image",
      x: at.x - w / 2,
      y: at.y - h / 2,
      w,
      h,
      data: {
        w,
        h,
        variants,
        rot: Math.round((Math.random() - 0.5) * 90) / 10,
        shape: Math.floor(Math.random() * 4),
        alt: file.name.replace(/\.[^.]+$/, ""),
      },
      meta: { touched: clockNow() },
    },
  ]);
  return id ?? null;
}
