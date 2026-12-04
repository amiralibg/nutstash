// Callback data is short (Telegram allows 64 bytes): "<action>:<id>[:<id>]".
// Every handler re-checks that the item belongs to the sender.

export const cb = {
  areaMenu: (itemId: number) => `am:${itemId}`,
  setArea: (itemId: number, areaId: number) => `sa:${itemId}:${areaId}`,
  projectMenu: (itemId: number) => `pm:${itemId}`,
  setProject: (itemId: number, projectId: number) => `sp:${itemId}:${projectId}`,
  back: (itemId: number) => `bk:${itemId}`,
  undo: (itemId: number) => `un:${itemId}`,
} as const;

export const cbPattern = {
  areaMenu: /^am:(\d+)$/,
  setArea: /^sa:(\d+):(\d+)$/,
  projectMenu: /^pm:(\d+)$/,
  setProject: /^sp:(\d+):(\d+)$/,
  back: /^bk:(\d+)$/,
  undo: /^un:(\d+)$/,
} as const;
