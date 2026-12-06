import { defineItemType } from "@wisp/canvas-core";
import type { ItemComponent } from "@wisp/canvas-react";
import { useEffect, useState } from "react";
import { useWisp } from "../context.js";
import { anyData } from "./util.js";

/** A focus timer: a ring and numbers, no box. */
export interface TimerData {
  mins: number;
  label: string;
  /** Running until this instant. */
  end: number | null;
  /** Paused with this much left. */
  left: number | null;
  fired: boolean;
}

export const timerLeft = (d: TimerData, now = Date.now()) =>
  d.end ? Math.max(0, d.end - now) : (d.left ?? d.mins * 60_000);
const fmt = (ms: number) => {
  const t = Math.ceil(ms / 1000);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

const TimerView: ItemComponent<TimerData> = ({ item }) => {
  const { editor } = useWisp();
  const d = item.data;
  const [now, setNow] = useState(() => Date.now());
  const running = !!d.end && timerLeft(d, now) > 0;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const rem = timerLeft(d, now);
  const done = !!d.end && rem === 0;
  const C = 163.4;
  const set = (patch: Partial<TimerData>) =>
    editor.store.update<TimerData>(item.id, { data: patch, meta: { touched: Date.now() } });
  const toggle = () => {
    if (running) set({ left: (d.end ?? 0) - Date.now(), end: null });
    else
      set({
        end: Date.now() + (d.left && !d.end ? d.left : d.mins * 60_000),
        left: null,
        fired: false,
      });
  };
  const plus = () => {
    if (running) set({ mins: d.mins + 5, end: (d.end ?? 0) + 5 * 60_000 });
    else
      set({
        mins: d.mins + 5,
        end: null,
        left: (d.left ?? (done ? 0 : d.mins * 60_000)) + 5 * 60_000,
        fired: false,
      });
  };
  const rename = () => {
    const v = prompt("What is this block for?", d.label);
    if (v?.trim()) set({ label: v.trim() });
  };
  return (
    <div className={`tmr${running ? " run" : ""}${done ? " done" : ""}`}>
      <svg viewBox="0 0 64 64" aria-hidden>
        <circle className="trk" cx="32" cy="32" r="26" />
        <circle
          className="prg"
          cx="32"
          cy="32"
          r="26"
          strokeDasharray={C}
          strokeDashoffset={(C * (1 - rem / (d.mins * 60_000))).toFixed(1)}
        />
      </svg>
      <div>
        <div className="tt" role="timer" aria-live="off">
          {done ? "Done" : fmt(rem)}
        </div>
        <button type="button" className="tl" data-canvas-interactive onClick={rename}>
          {d.label}
        </button>
        <div className="tb">
          <button type="button" data-canvas-interactive onClick={toggle}>
            {running ? "Pause" : done ? "Again" : d.left ? "Resume" : "Start"}
          </button>
          <button type="button" data-canvas-interactive onClick={plus}>
            +5 min
          </button>
        </div>
      </div>
    </div>
  );
};

export const timerType = defineItemType<TimerData, ItemComponent<TimerData>>({
  type: "timer",
  version: 1,
  schema: anyData<TimerData>(),
  create: (i) => ({
    mins: i.mins ?? 25,
    label: i.label ?? "Focus block",
    end: i.end ?? null,
    left: i.left ?? null,
    fired: i.fired ?? false,
  }),
  bounds: (it, m) => ({
    x: it.x,
    y: it.y,
    w: (m?.w ?? 220) * it.scale,
    h: (m?.h ?? 70) * it.scale,
  }),
  measure: "auto",
  resize: "scale",
  render: TimerView,
  label: (it) => `${it.data.label} timer`,
});
