import type { Editor } from "@wisp/canvas-core";

declare global {
  interface Window {
    __canvas: { editor: Editor; perf: { commits: number; ready: boolean } };
  }
}
