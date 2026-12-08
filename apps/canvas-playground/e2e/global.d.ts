import type { Editor } from "@wisp/canvas-core";
import type { AwarenessApi } from "@wisp/canvas-core/awareness";

declare global {
  interface Window {
    __canvas: {
      editor: Editor;
      perf: { commits: number; ready: boolean };
      aware: AwarenessApi | undefined;
    };
  }
}
