import { defineItemType, type Editor, type Point } from "@wisp/canvas-core";
import { apiFetch } from "../../lib/server.js";
import type { ItemComponent } from "@wisp/canvas-react";
import { now as clockNow } from "../clock.js";
import { anyData } from "./util.js";

/** A link with its preview. */
export interface LinkData {
  url: string;
  title: string;
  description: string;
  site: string;
  image: string | null;
}

const LinkView: ItemComponent<LinkData> = ({ item, lod }) => (
  <div className="link">
    <div className="link-site">{item.data.site}</div>
    <a
      className="link-title"
      href={item.data.url}
      target="_blank"
      rel="noopener noreferrer"
      data-canvas-interactive
      dir="auto"
    >
      {item.data.title}
    </a>
    {lod === "full" && item.data.description && (
      <p className="link-desc" dir="auto">
        {item.data.description}
      </p>
    )}
  </div>
);

export const linkType = defineItemType<LinkData, ItemComponent<LinkData>>({
  type: "link",
  version: 1,
  schema: anyData<LinkData>(),
  create: (i) => ({
    url: i.url ?? "",
    title: i.title ?? i.url ?? "",
    description: i.description ?? "",
    site: i.site ?? "",
    image: i.image ?? null,
  }),
  bounds: (it, m) => ({
    x: it.x,
    y: it.y,
    w: (m?.w ?? 300) * it.scale,
    h: (m?.h ?? 80) * it.scale,
  }),
  measure: "auto",
  resize: "scale",
  render: LinkView,
  label: (it) => it.data.title,
  clipboard: {
    toText: (d) => d.url,
    toHtml: (d) => `<a href="${encodeURI(d.url)}">${d.title.replace(/[<>&]/g, "")}</a>`,
  },
});

/** Add → Link: asks for a URL, reads its preview on the server, places a card. */
export async function addLink(editor: Editor, at: Point): Promise<void> {
  const raw = prompt("Link")?.trim();
  if (!raw) return;
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let data: LinkData = {
    url,
    title: url.replace(/^https?:\/\//, ""),
    description: "",
    site: new URL(url).hostname,
    image: null,
  };
  try {
    const r = await apiFetch(`/link-preview?url=${encodeURIComponent(url)}`);
    if (r.ok) data = (await r.json()) as LinkData;
  } catch {
    /* offline: keep the bare link */
  }
  editor.createItems([
    { type: "link", x: at.x, y: at.y, data: { ...data }, meta: { touched: clockNow() } },
  ]);
}
