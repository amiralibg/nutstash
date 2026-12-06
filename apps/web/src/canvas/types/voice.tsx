import { defineItemType } from "@wisp/canvas-core";
import type { ItemComponent } from "@wisp/canvas-react";
import { useEffect, useState } from "react";
import { blobUrl } from "../blobs.js";
import { Icon, icons } from "../chrome/icons.js";
import { anyData } from "./util.js";

/** A voice note: playable audio, plus its transcript when one was made. */
export interface VoiceData {
  key: string;
  mime: string;
  seconds: number;
  transcript: string | null;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

const VoiceView: ItemComponent<VoiceData> = ({ item }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void blobUrl(item.data.key).then((u) => live && setSrc(u));
    return () => {
      live = false;
    };
  }, [item.data.key]);
  return (
    <div className="voice">
      <div className="voice-head">
        <Icon size={18}>{icons.voice}</Icon>
        <span>{fmt(item.data.seconds)}</span>
      </div>
      {src && <audio controls preload="none" src={src} data-canvas-interactive />}
      {item.data.transcript && (
        <p className="voice-text" dir="auto">
          {item.data.transcript}
        </p>
      )}
    </div>
  );
};

export const voiceType = defineItemType<VoiceData, ItemComponent<VoiceData>>({
  type: "voice",
  version: 1,
  schema: anyData<VoiceData>(),
  create: (i) => ({
    key: i.key ?? "",
    mime: i.mime ?? "audio/ogg",
    seconds: i.seconds ?? 0,
    transcript: i.transcript ?? null,
  }),
  bounds: (it, m) => ({
    x: it.x,
    y: it.y,
    w: (m?.w ?? 280) * it.scale,
    h: (m?.h ?? 80) * it.scale,
  }),
  measure: "auto",
  resize: "scale",
  render: VoiceView,
  label: (it) => it.data.transcript?.slice(0, 60) || `Voice note, ${fmt(it.data.seconds)}`,
  clipboard: { toText: (d) => d.transcript ?? "" },
});
