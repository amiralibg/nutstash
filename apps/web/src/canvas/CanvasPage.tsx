import { now as clockNow } from "./clock.js";
import "@fontsource-variable/geist";
import "./canvas.css";
import { localStorageCameraStore, type ItemSnapshot, type Point } from "@wisp/canvas-core";
import { Canvas, useCanvasEditor } from "@wisp/canvas-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { useMe } from "../lib/session.js";
import { apiUrl, authHeaders } from "../lib/server.js";
import { AI_OFF, useAiBriefLoader, type AiFlags } from "./ai.js";
import { consumeShare, pendingShare } from "./share.js";
import { isDesktop, setTrayStatus } from "../desktop/bridge.js";

const DesktopChrome = lazy(() =>
  import("../desktop/Chrome.js").then((m) => ({ default: m.DesktopChrome })),
);
import { archiveDoneTasks } from "./actions.js";
import { idbBlobStore } from "./blobs.js";
import { useBrief } from "./brief-data.js";
import { setSkewDays, skewDays } from "./clock.js";
import { AddMenu } from "./chrome/AddMenu.js";
import { Brief } from "./chrome/Brief.js";
import { ListView } from "./chrome/ListView.js";
import { Notes } from "./chrome/Notes.js";
import { absorb, pop } from "./chrome/effects.js";
import { OneThingPill } from "./chrome/OneThing.js";
import { Archive } from "./chrome/Archive.js";
import { Search } from "./chrome/Search.js";
import { TopBar } from "./chrome/SectionsBar.js";
import { TaskMenu } from "./chrome/TaskMenu.js";
import { Tips } from "./chrome/Tips.js";
import { loopToTidy, tidyAll, tidyLoop } from "./tidy.js";
import { Hint, TOOLS, Toolbar, useSetTool } from "./chrome/Toolbar.js";
import { WispContext, tickClock, type WispContextValue } from "./context.js";
import { wispDecorate, type DecorateState } from "./decorate.js";
import { WispDoc } from "./doc.js";
import { importLegacy } from "./legacy-import.js";
import { HttpSync } from "./sync.js";
import { isClosedLoop, makeLoop } from "./loops.js";
import { startBlock, taskTool, writeTool } from "./tools.js";
import { addImage, imageType } from "./types/image.js";
import { newLineId, textType } from "./types/text.js";
import { addLink, linkType } from "./types/link.js";
import { timerType } from "./types/timer.js";
import { voiceType } from "./types/voice.js";
import { ui, useUi } from "./ui.js";
import { togglePin, toggleStack, wispAwareness } from "./awareness.js";
import { linesFromText } from "@wisp/shared";

/** What decorate() reads; updated outside React renders. */
class DecorateHolder {
  current: DecorateState = { now: clockNow(), spotlight: null, oneThing: null, flashId: null };
  set(next: DecorateState): void {
    this.current = next;
  }
  read = (): DecorateState => this.current;
}

const THEME_KEY = "wisp:theme";
const readTheme = () => {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
};

/** The Wisp canvas at /canvas. Dark always, unless light is picked. */
export default function CanvasPage() {
  const me = useMe();
  if (!me.data) return null;
  const on = !!me.data.aiProvider && me.data.aiEnabled;
  return (
    <WispCanvas
      userId={me.data.id}
      timeZone={me.data.timezone}
      ai={on ? { on, brief: me.data.aiBrief } : AI_OFF}
    />
  );
}

function WispCanvas({
  userId,
  timeZone,
  ai: aiProp,
}: {
  userId: number;
  timeZone: string;
  ai: AiFlags;
}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the two switches
  const ai = useMemo(() => aiProp, [aiProp.on, aiProp.brief]);
  const { t } = useTranslation();
  const [doc] = useState(() => new Y.Doc());
  const wisp = useMemo(() => new WispDoc(doc), [doc]);
  // A mutable holder read by decorate() on every frame that re-decorates.
  const [deco] = useState(() => new DecorateHolder());
  const [theme, setTheme] = useState(readTheme);
  const [importing, setImporting] = useState(false);
  const [synced, setSynced] = useState(false);
  const [visit] = useState(() => {
    const key = `wisp:lastVisit:${userId}`;
    let last: number | null = null;
    try {
      last = Number(localStorage.getItem(key)) || null;
    } catch {
      /* storage blocked */
    }
    return { key, last, start: clockNow() };
  });
  const [skew, setSkew] = useState(0);
  const view = useUi("view");
  const dev = import.meta.env.DEV || new URLSearchParams(location.search).has("dev");

  const editor = useCanvasEditor({
    doc,
    types: [textType, imageType, timerType, voiceType, linkType],
    tools: [writeTool, taskTool],
    initialTool: "write",
    persistence: (d) => {
      // IndexedDB first (works offline), then the server in the background.
      const idb = new IndexeddbPersistence(`wisp:canvas:${userId}`, d);
      const sync = new HttpSync(d, { base: apiUrl(""), headers: authHeaders });
      void idb.whenSynced.then(() => sync.start());
      return {
        whenSynced: idb.whenSynced,
        destroy: () => {
          sync.destroy();
          return idb.destroy();
        },
      };
    },
    blobs: idbBlobStore,
    camera: localStorageCameraStore(`wisp:camera:${userId}`),
    decorate: wispDecorate(deco.read),
    inkSize: 2.6,
    // Blocks and loops make room for each other as they grow or are dropped.
    plugins: [wispAwareness((id) => ui.get().editingId === id)],
  });

  // Theme on <html> while the canvas is open.
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.dataset.theme;
    root.dataset.theme = theme;
    root.dataset.wisp = "";
    return () => {
      if (prev) root.dataset.theme = prev;
      delete root.dataset.wisp;
    };
  }, [theme]);

  const refresh = () => {
    const one = wisp.todaysOneThing(timeZone);
    const s = ui.get();
    deco.set({
      now: clockNow(),
      oneThing: one?.itemId ?? null,
      spotlight: s.spotlight && one ? one.itemId : null,
      flashId: s.flashId,
    });
    editor.redecorate();
  };

  const go = (id: string) => {
    editor.commands.zoomToItem(id);
    editor.selection.set([id]);
    ui.set({ flashId: id });
    setTimeout(() => ui.get().flashId === id && ui.set({ flashId: null }), 1200);
  };

  const center = (): Point => {
    const c = editor.viewportCenter();
    return { x: c.x - 80, y: c.y - 40 };
  };

  const pickImages = (at?: Point) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = () => {
      const p = at ?? editor.viewportCenter();
      [...(input.files ?? [])].forEach(
        (f, i) => void addImage(editor, f, { x: p.x + i * 30, y: p.y + i * 30 }),
      );
    };
    input.click();
  };

  useEffect(() => {
    const offs: (() => void)[] = [];
    // Loading: purge old Let go entries; first visit shows the tips.
    void editor.persistence?.whenSynced.then(() => {
      wisp.purgeArchive();
      setSynced(true);
      if (!wisp.pref("tipsSeen", false)) ui.set({ tipsOpen: true });
      refresh();
    });

    offs.push(
      editor.on("strokeCommit", ({ id, points, shape }) => {
        const t = clockNow();
        editor.store.update(id, { meta: { touched: t, created: t } });
        // A rectangle or ellipse is always a loop; an arrow never is.
        if (shape ? shape !== "arrow" : isClosedLoop(points)) makeLoop(editor, id);
      }),
      editor.on("transformEnd", ({ ids }) => {
        const now = clockNow();
        editor.store.transact(() =>
          ids.forEach((id) => editor.store.update(id, { meta: { touched: now } })),
        );
      }),
      editor.on("itemDelete", ({ items }) => {
        // Everything removed on purpose goes to Let go, restorable for 30 days.
        const keep = items.filter(
          (it: ItemSnapshot) =>
            !(it.type === "text" && !(it.data as { lines?: unknown[] }).lines?.length),
        );
        if (keep.length) wisp.archiveItems(keep);
      }),
      editor.on("itemCreate", ({ ids }) => {
        // Undoing a delete brings the item back; drop its archive copy.
        const back = ids.filter((id) => wisp.archive.has(id));
        if (back.length) doc.transact(() => back.forEach((id) => wisp.archive.delete(id)));
      }),
      editor.on("hold", ({ id }) => {
        const one = wisp.todaysOneThing(timeZone);
        if (one?.itemId === id) {
          wisp.setOneThing(null);
          ui.set({ spotlight: false });
        } else {
          wisp.setOneThing(id);
          editor.store.update(id, { meta: { touched: clockNow() } });
          ui.set({ spotlight: true });
          navigator.vibrate?.(15);
        }
      }),
      editor.on("paste", ({ text, files, world }) => {
        const images = files.filter((f) => f.type.startsWith("image/"));
        if (images.length)
          images.forEach(
            (f, i) => void addImage(editor, f, { x: world.x + i * 30, y: world.y + i * 30 }),
          );
        else if (text.trim()) {
          const lines = linesFromText(text.replace(/\r\n?/g, "\n").replace(/\n+$/, ""), {
            now: clockNow(),
            timeZone,
            newId: newLineId,
          });
          editor.createItems([
            {
              type: "text",
              x: world.x,
              y: world.y,
              data: { lines },
              meta: { touched: clockNow() },
            },
          ]);
        }
      }),
    );

    const onState = () => refresh();
    wisp.state.observe(onState);
    offs.push(() => wisp.state.unobserve(onState));
    offs.push(
      ui.subscribe(() => {
        const s = ui.get();
        const one = deco.current.oneThing;
        const want = s.spotlight && one ? one : null;
        if (want !== deco.current.spotlight || s.flashId !== deco.current.flashId) refresh();
      }),
    );
    const minute = setInterval(() => {
      tickClock();
      refresh();
    }, 60_000);
    offs.push(() => clearInterval(minute));

    const root = editor.view?.root;
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const rect = root?.getBoundingClientRect();
      const p = editor.screenToWorld({
        x: e.clientX - (rect?.left ?? 0),
        y: e.clientY - (rect?.top ?? 0),
      });
      [...(e.dataTransfer?.files ?? [])]
        .filter((f) => f.type.startsWith("image/"))
        .forEach((f, i) => void addImage(editor, f, { x: p.x + i * 30, y: p.y + i * 30 }));
    };
    root?.addEventListener("dragover", over);
    root?.addEventListener("drop", drop);
    offs.push(() => {
      root?.removeEventListener("dragover", over);
      root?.removeEventListener("drop", drop);
    });
    return () => offs.forEach((off) => off());
    // The editor and doc live as long as this component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, wisp]);

  const pick = useSetTool((id) => editor.tools.set(id));

  // Remember when this visit ended, for "Last here … ago".
  useEffect(() => {
    const stamp = () => {
      try {
        localStorage.setItem(visit.key, String(clockNow()));
      } catch {
        /* storage blocked */
      }
    };
    const hidden = () => document.hidden && stamp();
    addEventListener("pagehide", stamp);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stamp();
      removeEventListener("pagehide", stamp);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [visit]);

  const brief = useBrief({
    editor,
    wisp,
    timeZone,
    lastVisit: visit.last,
    sessionStart: visit.start,
  });

  // Keyboard: tools, add, fit, tips, search. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ui.set({ searchOpen: !ui.get().searchOpen });
        return;
      }
      const target = e.target as Element;
      if (
        target.closest("input, textarea, [contenteditable]:not([contenteditable=false])") ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      const tool = TOOLS.find((x) => x.key === e.key || (x.id === "draw" && e.key === "d"));
      if (tool) return pick(tool.id);
      if (e.key === "a") ui.set({ addOpen: !ui.get().addOpen });
      else if (e.key === "b") ui.set({ briefOpen: !ui.get().briefOpen });
      else if (e.key === "g") ui.set({ view: ui.get().view === "canvas" ? "list" : "canvas" });
      else if (e.key === "f") editor.commands.fitContent({ insets: { bottom: 70 } });
      else if (e.key === "p" && editor.selection.ids.length) {
        const on = togglePin(editor, editor.selection.ids);
        pop(
          innerWidth / 2 - 60,
          innerHeight / 2,
          t(on ? "canvas.add.pinned" : "canvas.add.unpinned"),
        );
      } else if (e.key === "?") ui.set({ tipsOpen: !ui.get().tipsOpen });
      else if (e.key === "Escape") {
        const s = ui.get();
        if (s.addOpen) ui.set({ addOpen: false });
        else if (s.tipsOpen) ui.set({ tipsOpen: false });
        else if (s.archiveOpen) ui.set({ archiveOpen: false });
        else if (s.spotlight) ui.set({ spotlight: false });
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const ctx: WispContextValue = useMemo(
    () => ({
      editor,
      wisp,
      timeZone,
      ai,
      onRemember: (facts, from) => {
        for (const f of facts) {
          wisp.remember(f);
          absorb(
            f,
            from,
            document.querySelector(".brief .memh") ?? document.querySelector(".brief"),
          );
        }
      },
      onTick: (x, y) => pop(x, y),
    }),
    [editor, wisp, timeZone, ai],
  );
  useAiBriefLoader(ai, editor, wisp, timeZone, synced);

  // Desktop: the menu bar shows the one thing and how many things are due now.
  const oneLabel = brief.oneThing?.label ?? null;
  const nowCount = brief.now.length;
  useEffect(() => setTrayStatus(oneLabel, nowCount), [oneLabel, nowCount]);

  // Opened from a reminder (`/?item=…`): fly to that item once it's here.
  useEffect(() => {
    if (!synced) return;
    const params = new URLSearchParams(location.search);
    const id = params.get("item");
    if (!id) return;
    params.delete("item");
    const rest = params.toString();
    history.replaceState(history.state, "", `${location.pathname}${rest ? `?${rest}` : ""}`);
    if (editor.store.has(id)) return go(id);
    const stop = editor.store.subscribe(() => {
      if (!editor.store.has(id)) return;
      stop();
      go(id);
    });
    const timer = setTimeout(stop, 10_000);
    return () => (stop(), clearTimeout(timer));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, after the first sync
  }, [synced]);

  // Opened by the share target: send what was shared to the Inbox, then fly there once the
  // server's change has synced back.
  useEffect(() => {
    const id = synced ? pendingShare() : null;
    if (!id) return;
    let off = () => {};
    void consumeShare(id)
      .then((ids) => {
        const target = ids.at(-1);
        pop(
          innerWidth / 2 - 60,
          innerHeight / 2,
          t(ids.length ? "canvas.share.saved" : "canvas.share.failed"),
        );
        if (!target) return;
        if (editor.store.has(target)) return go(target);
        const stop = editor.store.subscribe(() => {
          if (!editor.store.has(target)) return;
          off();
          go(target);
        });
        const timer = setTimeout(() => off(), 10_000);
        off = () => (stop(), clearTimeout(timer));
      })
      .catch(() => pop(innerWidth / 2 - 60, innerHeight / 2, t("canvas.share.failed")));
    return () => off();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, after the first sync
  }, [synced]);

  const doImport = async () => {
    setImporting(true);
    try {
      const n = await importLegacy(editor, wisp);
      ui.set({ tipsOpen: false });
      pop(innerWidth / 2 - 60, innerHeight / 2, t("canvas.import.done", { count: n }));
    } catch {
      pop(innerWidth / 2 - 60, innerHeight / 2, t("canvas.import.failed"));
    } finally {
      setImporting(false);
    }
  };

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode */
    }
    setTheme(next);
  };

  const runArchiveDone = () => {
    const n = archiveDoneTasks(editor, wisp);
    pop(
      innerWidth / 2 - 60,
      innerHeight / 2,
      n ? t("canvas.add.archiveDoneCount", { count: n }) : t("canvas.add.archiveDoneNone"),
    );
  };

  const runTidyAll = () => {
    const n = tidyAll(editor);
    pop(innerWidth / 2 - 60, innerHeight / 2, t("canvas.add.tidyAllDone", { count: n }));
  };

  const jumpFromList = (id: string) => {
    ui.set({ view: "canvas" });
    requestAnimationFrame(() => go(id));
  };

  return (
    <WispContext.Provider value={ctx}>
      <main className="wisp" aria-busy={!synced}>
        {isDesktop() && (
          <Suspense fallback={null}>
            <DesktopChrome label={brief.oneThing?.label ?? null} />
          </Suspense>
        )}
        <Canvas
          editor={editor}
          className="wisp-canvas"
          label={t("canvas.label")}
          annotations={<Notes editor={editor} wisp={wisp} timeZone={timeZone} />}
        >
          <TopBar
            editor={editor}
            onJumpSection={(id) => {
              editor.commands.zoomToItem(id);
              ui.set({ flashId: id });
              setTimeout(() => ui.get().flashId === id && ui.set({ flashId: null }), 1200);
            }}
          />
          {view === "canvas" && (
            <>
              <Brief
                brief={brief}
                editor={editor}
                wisp={wisp}
                timeZone={timeZone}
                onGo={go}
                dev={
                  dev
                    ? {
                        skewDays: skew,
                        skip: () => {
                          setSkewDays(skewDays() + 1);
                          setSkew(skewDays());
                          tickClock();
                          refresh();
                        },
                        real: () => {
                          setSkewDays(0);
                          setSkew(0);
                          tickClock();
                          refresh();
                        },
                        reset: () => {
                          if (!confirm(t("canvas.dev.resetConfirm"))) return;
                          doc.transact(() => {
                            for (const k of [...editor.store.items.keys()])
                              editor.store.items.delete(k);
                            wisp.memory.delete(0, wisp.memory.length);
                            for (const k of [...wisp.archive.keys()]) wisp.archive.delete(k);
                            for (const k of [...wisp.state.keys()]) wisp.state.delete(k);
                          });
                          editor.history.clear();
                        },
                      }
                    : null
                }
              />
              <OneThingPill editor={editor} wisp={wisp} timeZone={timeZone} onGo={go} />
              <Hint />
              <AddMenu
                center={center}
                actions={{
                  text: (p) => startBlock(editor, p),
                  task: (p) => startBlock(editor, p, "[ ] "),
                  habit: (p) => startBlock(editor, p, "[ ] @daily "),
                  image: () => pickImages(),
                  link: (p) => void addLink(editor, p),
                  tool: (id) => pick(id),
                  tidyAll: runTidyAll,
                  archiveDone: runArchiveDone,
                  tidy: (p) => {
                    const loop = loopToTidy(editor, { x: p.x + 80, y: p.y + 40 });
                    const done = loop ? tidyLoop(editor, loop.id) : false;
                    pop(
                      innerWidth / 2 - 60,
                      innerHeight / 2,
                      t(done ? "canvas.add.tidyDone" : "canvas.add.tidyNone"),
                    );
                    return done;
                  },
                  pin: () => {
                    const on = togglePin(editor, editor.selection.ids);
                    pop(
                      innerWidth / 2 - 60,
                      innerHeight / 2,
                      t(
                        on === null
                          ? "canvas.add.pinNone"
                          : on
                            ? "canvas.add.pinned"
                            : "canvas.add.unpinned",
                      ),
                    );
                  },
                  stack: (p) => {
                    const loop = loopToTidy(editor, { x: p.x + 80, y: p.y + 40 });
                    const on = loop ? toggleStack(editor, loop.id) : null;
                    pop(
                      innerWidth / 2 - 60,
                      innerHeight / 2,
                      t(
                        on === null
                          ? "canvas.add.stackNone"
                          : on
                            ? "canvas.add.stacked"
                            : "canvas.add.unstacked",
                      ),
                    );
                  },
                  timer: (p) =>
                    editor.createItems([
                      { type: "timer", x: p.x, y: p.y, data: {}, meta: { touched: clockNow() } },
                    ]),
                }}
              />
              <Toolbar
                setTool={pick}
                onFit={() => editor.commands.fitContent({ insets: { bottom: 70 } })}
              />
            </>
          )}
          {view === "list" && (
            <ListView
              editor={editor}
              wisp={wisp}
              brief={brief}
              timeZone={timeZone}
              onJumpToCanvas={jumpFromList}
            />
          )}
          <Tips
            onDone={() => wisp.setPref("tipsSeen", true)}
            onImport={wisp.pref("importedAt", 0) ? null : () => void doImport()}
            importing={importing}
            theme={theme}
            onTheme={toggleTheme}
          />
          <Search
            editor={editor}
            wisp={wisp}
            theme={theme}
            onGo={go}
            actions={{
              toggleView: () => ui.set({ view: ui.get().view === "canvas" ? "list" : "canvas" }),
              archiveDone: runArchiveDone,
              tidyAll: runTidyAll,
              toggleTheme,
              openSettings: () => {
                location.href = "/settings";
              },
            }}
          />
          <Archive editor={editor} wisp={wisp} onGo={jumpFromList} />
          <TaskMenu editor={editor} wisp={wisp} timeZone={timeZone} />
        </Canvas>
      </main>
    </WispContext.Provider>
  );
}
