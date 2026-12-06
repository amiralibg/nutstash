import { act, render } from "@testing-library/react";
import { anyObject, createEditor, defineItemType, type Editor } from "@wisp/canvas-core";
import { Profiler, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  Canvas,
  portalHostOf,
  reactAdapter,
  useSelection,
  type ItemComponent,
} from "../src/index.js";

interface Note {
  text: string;
}

const NoteView: ItemComponent<Note> = ({ item, lod }) => <p data-lod={lod}>{item.data.text}</p>;

const note = defineItemType<Note, ItemComponent<Note>>({
  type: "note",
  version: 1,
  schema: anyObject<Note>(),
  create: (i) => ({ text: i.text ?? "" }),
  bounds: (it) => ({ x: it.x, y: it.y, w: 100, h: 30 }),
  render: NoteView,
});

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

function setup(n = 3) {
  editor = createEditor({ types: [note], adapter: reactAdapter });
  editor.createItems(
    Array.from({ length: n }, (_, i) => ({
      type: "note",
      x: i * 120,
      y: 0,
      data: { text: `note ${i}` },
    })),
  );
  return editor;
}

describe("<Canvas>", () => {
  it("renders item components into engine-owned elements", () => {
    const ed = setup();
    const { container } = render(<Canvas editor={ed} label="Board" />);
    act(() => {
      ed.camera.setViewportSize({ w: 800, h: 600 });
      ed.view!.flushNow();
    });
    const items = container.querySelectorAll(".cv-item p");
    expect([...items].map((p) => p.textContent)).toEqual(["note 0", "note 1", "note 2"]);
    expect(container.firstElementChild!.getAttribute("aria-label")).toBe("Board");
  });

  it("commits nothing while the camera pans inside the margin", () => {
    const ed = setup(50);
    let commits = 0;
    render(
      <Profiler id="c" onRender={() => commits++}>
        <Canvas editor={ed} />
      </Profiler>,
    );
    act(() => {
      ed.camera.setViewportSize({ w: 800, h: 600 });
      for (let i = 0; i < 10; i++) ed.view!.flushNow();
    });
    const before = commits;
    const flushes = portalHostOf(ed)!.flushes;
    act(() => {
      for (let i = 0; i < 30; i++) {
        ed.camera.panBy(-3, -2);
        ed.camera.zoomAt({ x: 400, y: 300 }, 1.003);
        ed.view!.flushNow();
      }
    });
    expect(commits).toBe(before);
    expect(portalHostOf(ed)!.flushes).toBe(flushes);
  });

  it("re-renders only the item that changed", () => {
    const ed = setup(3);
    const renders: string[] = [];
    const Spy: ItemComponent<Note> = ({ item }) => {
      renders.push(item.id);
      return <span>{item.data.text}</span>;
    };
    editor!.destroy();
    editor = createEditor({ types: [{ ...note, render: Spy }], adapter: reactAdapter });
    const ids = editor.createItems(
      [0, 1, 2].map((i) => ({ type: "note", x: i * 120, data: { text: String(i) } })),
    );
    const ed2 = editor;
    render(<Canvas editor={ed2} />);
    act(() => {
      ed2.camera.setViewportSize({ w: 800, h: 600 });
      ed2.view!.flushNow();
    });
    renders.length = 0;
    act(() => {
      ed2.store.update(ids[1]!, { data: { text: "changed" } });
      ed2.view!.flushNow();
    });
    expect(renders).toEqual([ids[1]]);
    void ed;
  });

  it("hooks follow the selection", () => {
    const ed = setup(2);
    function Count() {
      return <output>{useSelection().length}</output>;
    }
    function App() {
      const [show] = useState(true);
      return show ? (
        <Canvas editor={ed}>
          <Count />
        </Canvas>
      ) : null;
    }
    const { container } = render(<App />);
    expect(container.querySelector("output")!.textContent).toBe("0");
    act(() => ed.commands.selectAll());
    expect(container.querySelector("output")!.textContent).toBe("2");
  });
});
