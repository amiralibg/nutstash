// A minimal canvas with one custom item type, rendered with plain DOM.
// Build it into any page that has <div id="canvas" style="position:fixed;inset:0"></div>.
import { anyObject, createEditor, defineItemType, type DomRender } from "../src/index.js";

interface Sticky {
  text: string;
}

const sticky = defineItemType<Sticky, DomRender<Sticky>>({
  type: "sticky",
  version: 1,
  schema: anyObject<Sticky>(),
  create: (init) => ({ text: init.text ?? "" }),
  bounds: (it, measured) => ({
    x: it.x,
    y: it.y,
    w: (measured?.w ?? 160) * it.scale,
    h: (measured?.h ?? 40) * it.scale,
  }),
  measure: "auto",
  render: (el, it) => {
    el.textContent = it.data.text;
    el.style.font = "16px system-ui";
  },
  label: (it) => it.data.text,
  clipboard: { toText: (d) => d.text },
});

export function start(container: HTMLElement): () => void {
  const editor = createEditor({ types: [sticky] });
  editor.mount(container);
  editor.createItems([
    { type: "sticky", x: 40, y: 40, data: { text: "Drag me" } },
    { type: "sticky", x: 240, y: 120, data: { text: "Shift+drag draws" } },
  ]);
  editor.on("strokeCommit", ({ id }) => console.log("drew", id));
  return () => editor.destroy();
}
