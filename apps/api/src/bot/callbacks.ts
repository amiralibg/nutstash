// Callback data is short (Telegram allows 64 bytes): "<action>:<id>[:<id>]".
// Every handler re-checks that the item belongs to the sender.

export const cb = {
  areaMenu: (itemId: number) => `am:${itemId}`,
  setArea: (itemId: number, areaId: number) => `sa:${itemId}:${areaId}`,
  projectMenu: (itemId: number) => `pm:${itemId}`,
  setProject: (itemId: number, projectId: number) => `sp:${itemId}:${projectId}`,
  back: (itemId: number) => `bk:${itemId}`,
  undo: (itemId: number) => `un:${itemId}`,
  /** Flip a capture between task and note. */
  kind: (itemId: number) => `kn:${itemId}`,
} as const;

export const cbPattern = {
  areaMenu: /^am:(\d+)$/,
  setArea: /^sa:(\d+):(\d+)$/,
  projectMenu: /^pm:(\d+)$/,
  setProject: /^sp:(\d+):(\d+)$/,
  back: /^bk:(\d+)$/,
  undo: /^un:(\d+)$/,
  kind: /^kn:(\d+)$/,
} as const;

// Task card ("/now") actions.
export const nowCb = {
  done: (id: number) => `nd:${id}`,
  skip: (id: number) => `ns:${id}`,
  tooBig: (id: number) => `nb:${id}`,
  snoozeMenu: (id: number) => `nz:${id}`,
  snooze: (id: number, option: SnoozeOption) => `nzz:${id}:${option}`,
  notThisWeek: (id: number) => `nw:${id}`,
  letGo: (id: number) => `nx:${id}`,
  firstStep: (id: number) => `nf:${id}`,
  back: (id: number) => `nk:${id}`,
  next: () => "nn",
  useSteps: (id: number) => `nsu:${id}`,
  ownSteps: (id: number) => `nso:${id}`,
} as const;

export const SNOOZE_OPTIONS = ["1h", "tonight", "tomorrow", "week"] as const;
export type SnoozeOption = (typeof SNOOZE_OPTIONS)[number];

export const nowPattern = {
  done: /^nd:(\d+)$/,
  skip: /^ns:(\d+)$/,
  tooBig: /^nb:(\d+)$/,
  snoozeMenu: /^nz:(\d+)$/,
  snooze: /^nzz:(\d+):(1h|tonight|tomorrow|week)$/,
  notThisWeek: /^nw:(\d+)$/,
  letGo: /^nx:(\d+)$/,
  firstStep: /^nf:(\d+)$/,
  back: /^nk:(\d+)$/,
  next: /^nn$/,
  useSteps: /^nsu:(\d+)$/,
  ownSteps: /^nso:(\d+)$/,
} as const;

// Day plan ("/today", "/plan", morning brief) actions.
export const planCb = {
  swap: (id: number) => `ps:${id}`,
  open: (id: number) => `po:${id}`,
  energy: (level: "low" | "med" | "high") => `pe:${level}`,
  go: () => "pg",
  replan: () => "pr",
} as const;

export const planPattern = {
  swap: /^ps:(\d+)$/,
  open: /^po:(\d+)$/,
  energy: /^pe:(low|med|high)$/,
  go: /^pg$/,
  replan: /^pr$/,
} as const;

export const eveningCb = { close: () => "eg" } as const;
export const eveningPattern = { close: /^eg$/ } as const;

export const tzCb = { set: (tz: string) => `tz:${tz}`, other: () => "tz?" } as const;
export const tzPattern = { set: /^tz:([\w/+-]+)$/, other: /^tz\?$/ } as const;
