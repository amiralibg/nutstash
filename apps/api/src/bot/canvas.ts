import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blobs, notificationsSent } from "@wisp/db";
import { and, eq } from "drizzle-orm";
import {
  ago,
  blockTouched,
  buildBrief,
  sectionOf,
  sectionsOf,
  type BriefBlock,
  type LineRecord,
  type Section,
} from "@wisp/shared";
import { Composer, InlineKeyboard } from "grammy";
import type { Message, PhotoSize } from "grammy/types";
import type * as Y from "yjs";
import {
  captureInto,
  makeNote,
  makeTask,
  snoozeLine,
  tickLine,
  undoCapture,
  type CaptureInput,
  type CaptureResult,
} from "../canvas/capture.js";
import { bareUrl, fetchPreview } from "../canvas/link-preview.js";
import { docItems, docSections, moveLinesTo } from "../canvas/sections.js";
import { migrateUser } from "../canvas/migrate-legacy.js";
import type { BotContext } from "./context.js";
import { originName, originUrl } from "./forward.js";
import { t } from "./i18n/index.js";

/** Undo and "Make it a task" stay on the reply for a day. */
const RECEIPT_MS = 24 * 3600_000;

interface Receipt {
  userId: number;
  docId: string;
  capture?: Pick<CaptureResult, "itemId" | "lineIds" | "merged">;
  /** The capture is a task now (it can be flipped to a note and back). */
  task?: boolean;
  /** Where it is, for the reply text: a section path, or the Inbox. */
  where?: string[] | null;
  line?: { itemId: string; lineId: string };
  /** Section ids behind the "move to" buttons, in button order. */
  sections?: string[];
  expires: number;
}

/** Button payloads are capped at 64 bytes, so buttons carry a short id into this map. */
const receipts = new Map<string, Receipt>();
function receipt(r: Omit<Receipt, "expires">, now: number): string {
  if (receipts.size > 5000) for (const [k, v] of receipts) if (v.expires < now) receipts.delete(k);
  const id = randomBytes(6).toString("base64url");
  receipts.set(id, { ...r, expires: now + RECEIPT_MS });
  return id;
}

const nowMs = (ctx: BotContext) => (ctx.deps.now?.() ?? new Date()).getTime();
/**
 * Whether this user's things live on the canvas. Someone who writes before the startup
 * migration reached them is moved over right here.
 */
async function onCanvas(ctx: BotContext): Promise<boolean> {
  if (!ctx.deps.canvas) return false;
  if (!ctx.user.canvasMigratedAt) {
    await migrateUser(ctx.deps.db, ctx.deps.canvas, ctx.user.id, nowMs(ctx));
    ctx.user = { ...ctx.user, canvasMigratedAt: new Date(nowMs(ctx)) };
  }
  return true;
}

function openCanvas(ctx: BotContext, kb: InlineKeyboard): InlineKeyboard {
  return ctx.deps.publicUrl
    ? kb.row().url(t("canvas.open"), `${ctx.deps.publicUrl.replace(/\/$/, "")}/`)
    : kb;
}

async function download(ctx: BotContext, fileId: string): Promise<Uint8Array<ArrayBuffer>> {
  const file = await ctx.api.getFile(fileId);
  const res = await fetch(`https://api.telegram.org/file/bot${ctx.api.token}/${file.file_path}`);
  if (!res.ok) throw new Error(`telegram file ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function storeBlob(ctx: BotContext, bytes: Uint8Array, mime: string): Promise<string> {
  const dir = ctx.deps.blobsDir;
  if (!dir) throw new Error("BLOBS_DIR not set");
  const key = randomUUID();
  await mkdir(join(dir, String(ctx.user.id)), { recursive: true });
  await writeFile(join(dir, String(ctx.user.id), key), bytes);
  await ctx.deps.db
    .insert(blobs)
    .values({ key, userId: ctx.user.id, mime, size: bytes.byteLength });
  return key;
}

/** Telegram sends several sizes; keep one per canvas variant (256, 1024, original). */
async function photoInput(
  ctx: BotContext,
  photos: PhotoSize[],
  caption: string,
  source: string,
): Promise<CaptureInput> {
  const sorted = [...photos].sort((a, b) => a.width - b.width);
  const pick = (px: number) =>
    sorted.find((p) => Math.max(p.width, p.height) >= px) ?? sorted.at(-1)!;
  const wanted = [256, 1024, 2560].map((px) => ({
    px,
    photo: px === 2560 ? sorted.at(-1)! : pick(px),
  }));
  const byFile = new Map<string, string>();
  const variants: { px: number; key: string }[] = [];
  for (const w of wanted) {
    let key = byFile.get(w.photo.file_unique_id);
    if (!key) {
      key = await storeBlob(ctx, await download(ctx, w.photo.file_id), "image/jpeg");
      byFile.set(w.photo.file_unique_id, key);
    }
    variants.push({ px: w.px, key });
  }
  const big = sorted.at(-1)!;
  return { kind: "image", variants, w: big.width, h: big.height, caption, source };
}

/** A voice note's words, or null (no transcriber, over the daily cap, or it failed). */
async function transcribe(
  ctx: BotContext,
  bytes: Uint8Array<ArrayBuffer>,
  mime: string,
): Promise<string | null> {
  const { transcriber, aiService, logger } = ctx.deps;
  if (!transcriber) return null;
  if (aiService && !(await aiService.reserve(ctx.user.id))) return null;
  try {
    return (await transcriber.transcribe(bytes, mime)) || null;
  } catch (err) {
    logger.warn({ err }, "voice transcription failed");
    return null;
  }
}

/** Text of a message plus, for forwards, where it came from. */
function textOf(message: Message): string {
  const text = message.text ?? message.caption ?? "";
  const origin = message.forward_origin;
  if (!origin) return text;
  const url = originUrl(origin);
  const from = `↪ ${originName(origin)}${url ? ` ${url}` : ""}`;
  return text ? `${text}\n${from}` : from;
}

async function inputFor(
  ctx: BotContext,
  message: Message,
  source: string,
): Promise<CaptureInput | null> {
  const caption = message.caption ?? "";
  if (message.photo?.length) return photoInput(ctx, message.photo, caption, source);
  if (message.voice) {
    const mime = message.voice.mime_type ?? "audio/ogg";
    const bytes = await download(ctx, message.voice.file_id);
    const text = await transcribe(ctx, bytes, mime);
    // Transcribed: a text capture, so @time, remember: and tasks work as typed.
    if (text) return { kind: "text", text: caption ? `${text}\n${caption}` : text, source };
    const key = await storeBlob(ctx, bytes, mime);
    return {
      kind: "voice",
      key,
      mime,
      seconds: message.voice.duration,
      caption,
      source,
    };
  }
  const text = textOf(message);
  if (!text.trim()) return null;
  const url = !message.forward_origin ? bareUrl(text) : null;
  if (url) {
    const p = await fetchPreview(url);
    if (p) return { kind: "link", ...p, source };
  }
  return { kind: "text", text, source };
}

/** "☑️ Task in your Inbox." / "📝 Note in Work › Landing page." */
function landed(task: boolean, where: string[] | null | undefined): string {
  return where
    ? t(task ? "canvas.taskIn" : "canvas.noteIn", { where: where.join(" › ") })
    : t(task ? "canvas.savedTask" : "canvas.saved");
}

function replyFor(r: CaptureResult): string {
  if (r.onlyMemory) return t("canvas.remembered", { fact: r.remembered.join("; ") });
  const parts = [
    r.merged && !r.section
      ? t(r.task ? "canvas.addedToLastTask" : "canvas.addedToLast")
      : landed(r.task, r.section ?? null),
  ];
  if (r.remembered.length) parts.push(t("canvas.remembered", { fact: r.remembered.join("; ") }));
  return parts.join("\n");
}

/** Text blocks of a canvas doc in brief form, tagged with their innermost section name. */
function blocksOf(doc: Y.Doc): BriefBlock[] {
  const its = docItems(doc);
  const secs = sectionsOf(its);
  const out: BriefBlock[] = [];
  for (const [id, y] of doc.getMap<Y.Map<unknown>>("items").entries()) {
    if (y.get("type") !== "text") continue;
    const lines =
      ((y.get("data") as Y.Map<unknown>).get("lines") as LineRecord[] | undefined) ?? [];
    const own = Number((y.get("meta") as Y.Map<unknown> | undefined)?.get("touched") ?? 0);
    const sec = sectionOf(its, secs, id);
    out.push({
      id,
      lines,
      touched: blockTouched(lines, own),
      loop: sec ? sec.path.join(" › ") : null,
    });
  }
  return out;
}

/** The pocket brief for /now: the one thing, what's due, later today, inbox, and going quiet. */
async function pocketBrief(ctx: BotContext): Promise<{ text: string; keyboard: InlineKeyboard }> {
  const canvas = ctx.deps.canvas!;
  const docId = await canvas.docIdFor(ctx.user.id);
  const doc = await canvas.doc(docId);
  const now = nowMs(ctx);
  const blocks = blocksOf(doc);
  const one = doc.getMap("wisp").get("oneThing") as
    { itemId: string; lineId?: string | null; setAt: number } | undefined;
  const label = (id: string, lineId?: string | null) => {
    const b = blocks.find((x) => x.id === id);
    const chosen =
      (lineId ? b?.lines.find((l) => l.id === lineId) : undefined) ??
      b?.lines.find((l) => l.text.trim());
    return chosen?.text.replace(/^\s*(\[[ xX]?\]|#)\s*/, "") ?? "";
  };
  const brief = buildBrief({
    now,
    timeZone: ctx.user.timezone,
    blocks,
    timers: [],
    memory: [],
    oneThing:
      one && blocks.some((b) => b.id === one.itemId) && now - one.setAt < 24 * 3600_000
        ? {
            itemId: one.itemId,
            ...(one.lineId ? { lineId: one.lineId } : {}),
            label: label(one.itemId, one.lineId),
          }
        : null,
    lastVisit: null,
    sessionStart: now,
    changedSince: 0,
  });
  const lines: string[] = [];
  const kb = new InlineKeyboard();
  if (brief.oneThing) lines.push(t("canvas.now.one", { label: esc(brief.oneThing.label) }));
  if (brief.now.length) {
    lines.push(t("canvas.now.due"));
    for (const r of brief.now.slice(0, 5)) {
      const where = r.loop ? ` <i>· ${esc(r.loop)}</i>` : "";
      const moved = r.moved ? ` <i>(${t("canvas.now.moved", { n: r.moved })})</i>` : "";
      lines.push(`• ${esc(r.label)}${where}${moved}`);
      const id = receipt(
        { userId: ctx.user.id, docId, line: { itemId: r.itemId, lineId: r.lineId! } },
        now,
      );
      if (r.isTask) kb.text(`✅ ${short(r.label)}`, `wd:${id}`);
      kb.text("+1h", `ws:${id}`).row();
    }
  }
  if (brief.later.length) {
    lines.push(t("canvas.now.later"));
    for (const r of brief.later.slice(0, 5)) {
      const time = new Date(r.due ?? 0).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: ctx.user.timezone,
      });
      const where = r.loop ? ` <i>· ${esc(r.loop)}</i>` : "";
      lines.push(`• ${time} ${esc(r.label)}${where}`);
    }
  }
  if (brief.inbox.length) lines.push(t("canvas.now.inbox", { n: brief.inbox.length }));
  if (brief.quiet.length)
    lines.push(
      t("canvas.now.quiet", { n: brief.quiet.length, oldest: ago(brief.quiet[0]?.quietFor ?? 0) }),
    );
  if (!lines.length) lines.push(t("canvas.now.calm"));
  return { text: lines.join("\n"), keyboard: openCanvas(ctx, kb) };
}

/** Pocket Inbox list for /inbox with quick Done buttons. */
async function pocketInbox(ctx: BotContext): Promise<{ text: string; keyboard: InlineKeyboard }> {
  const canvas = ctx.deps.canvas!;
  const docId = await canvas.docIdFor(ctx.user.id);
  const doc = await canvas.doc(docId);
  const now = nowMs(ctx);
  const blocks = blocksOf(doc);
  const brief = buildBrief({
    now,
    timeZone: ctx.user.timezone,
    blocks,
    timers: [],
    memory: [],
    oneThing: null,
    lastVisit: null,
    sessionStart: now,
    changedSince: 0,
  });
  const kb = new InlineKeyboard();
  if (!brief.inbox.length) {
    return { text: t("canvas.inbox.empty"), keyboard: openCanvas(ctx, kb) };
  }
  const lines = [t("canvas.inbox.title", { n: brief.inbox.length })];
  for (const r of brief.inbox.slice(0, 8)) {
    lines.push(`• ${esc(r.label)}`);
    if (r.isTask && r.lineId) {
      const id = receipt(
        { userId: ctx.user.id, docId, line: { itemId: r.itemId, lineId: r.lineId } },
        now,
      );
      kb.text(`✅ ${short(r.label)}`, `wd:${id}`).row();
    }
  }
  return { text: lines.join("\n"), keyboard: openCanvas(ctx, kb) };
}

const esc = (s: string) =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const short = (s: string) => (s.length > 24 ? `${s.slice(0, 23)}…` : s);

/**
 * The bot for users whose data lives on the canvas: everything sent becomes a block in the
 * Inbox loop; /now is the pocket brief. Users not on the canvas yet fall through to the
 * v0.1 handlers.
 */
export const canvasBot = new Composer<BotContext>();

canvasBot.command("now", async (ctx, next) => {
  if (!(await onCanvas(ctx))) return next();
  const { text, keyboard } = await pocketBrief(ctx);
  await ctx.reply(text, { parse_mode: "HTML", reply_markup: keyboard });
});

canvasBot.command("inbox", async (ctx, next) => {
  if (!(await onCanvas(ctx))) return next();
  const { text, keyboard } = await pocketInbox(ctx);
  await ctx.reply(text, { parse_mode: "HTML", reply_markup: keyboard });
});

canvasBot.command("help", async (ctx, next) => {
  if (!(await onCanvas(ctx))) return next();
  await ctx.reply(t("canvas.help"), {
    parse_mode: "HTML",
    reply_markup: openCanvas(ctx, new InlineKeyboard()),
  });
});

/** Up to ten sections to move a capture to, two to a row, the one it's in left out. */
function sectionButtons(
  kb: InlineKeyboard,
  receiptId: string,
  sections: readonly Section[],
  here: string | null,
): string[] {
  const ids: string[] = [];
  for (const s of sections) {
    if (s.id === here || ids.length >= 10) continue;
    if (ids.length % 2 === 0) kb.row();
    kb.text(short(s.path.join(" › ")), `wm:${receiptId}:${ids.length}`);
    ids.push(s.id);
  }
  return ids;
}

/**
 * Buttons under a capture reply: Undo, the task/note flip (text only), and a button per
 * section to move it to. Built again after every tap, so the reply always matches.
 */
async function receiptKeyboard(
  ctx: BotContext,
  id: string,
  flippable: boolean,
): Promise<InlineKeyboard> {
  const r = receipts.get(id)!;
  const kb = new InlineKeyboard().text(t("canvas.btn.undo"), `wu:${id}`);
  if (flippable && r.capture?.lineIds.length)
    kb.text(t(r.task ? "canvas.btn.note" : "canvas.btn.task"), r.task ? `wn:${id}` : `wt:${id}`);
  if (r.capture?.lineIds.length) {
    const doc = await ctx.deps.canvas!.doc(r.docId);
    const here = sectionHolding(doc, captureItem(doc, r.capture));
    r.sections = sectionButtons(kb, id, docSections(doc), here);
  }
  return kb;
}

/** The block holding a capture's first line now; it may have moved since. */
function captureItem(doc: Y.Doc, c: NonNullable<Receipt["capture"]>): string {
  const first = c.lineIds[0];
  if (!first) return c.itemId;
  for (const [id, y] of doc.getMap<Y.Map<unknown>>("items").entries()) {
    if (y.get("type") !== "text") continue;
    const lines = (y.get("data") as Y.Map<unknown>).get("lines") as LineRecord[] | undefined;
    if (lines?.some((l) => l.id === first)) return id;
  }
  return c.itemId;
}

/** The section a block sits in. */
function sectionHolding(doc: Y.Doc, itemId: string): string | null {
  const its = docItems(doc);
  return sectionOf(its, sectionsOf(its), itemId)?.id ?? null;
}

canvasBot.on("message", async (ctx, next) => {
  if (!(await onCanvas(ctx))) return next();
  const message = ctx.message;
  if (!message.forward_origin && (message.text ?? "").startsWith("/")) return next();
  const source = `tg:${message.chat.id}`;
  const input = await inputFor(ctx, message, source);
  if (!input) return next();
  const canvas = ctx.deps.canvas!;
  const docId = await canvas.docIdFor(ctx.user.id);
  let result: CaptureResult | null = null;
  await canvas.change(docId, (doc) => {
    // Text arrives as a task; "Make it a note" under the reply takes the box off.
    result = captureInto(doc, input, {
      now: nowMs(ctx),
      timeZone: ctx.user.timezone,
      asTask: true,
    });
  });
  const r = result as CaptureResult | null;
  if (!r) return;
  let kb = new InlineKeyboard();
  if (!r.onlyMemory) {
    const id = receipt(
      { userId: ctx.user.id, docId, capture: r, task: r.task, where: r.section ?? null },
      nowMs(ctx),
    );
    kb = await receiptKeyboard(ctx, id, input.kind === "text");
  }
  await ctx.reply(replyFor(r), {
    parse_mode: "HTML",
    reply_markup: openCanvas(ctx, kb),
    reply_parameters: { message_id: message.message_id },
  });
});

async function withReceipt(
  ctx: BotContext,
  fn: (r: Receipt) => Promise<string | null>,
): Promise<void> {
  const r = receipts.get(String(ctx.match?.[1]));
  if (!r || r.userId !== ctx.user.id || r.expires < nowMs(ctx)) {
    await ctx.answerCallbackQuery({ text: t("canvas.expired") });
    return;
  }
  const toast = await fn(r);
  await ctx.answerCallbackQuery(toast ? { text: toast } : {});
}

canvasBot.callbackQuery(/^wu:(.+)$/, (ctx) =>
  withReceipt(ctx, async (r) => {
    if (!r.capture) return null;
    await ctx.deps.canvas!.change(r.docId, (doc) => void undoCapture(doc, r.capture!));
    receipts.delete(String(ctx.match[1]));
    await ctx.editMessageText(t("canvas.undone"));
    return null;
  }),
);

canvasBot.callbackQuery(/^wm:([^:]+):(\d+)$/, (ctx) =>
  withReceipt(ctx, async (r) => {
    const sectionId = r.sections?.[Number(ctx.match[2])];
    if (!r.capture || !sectionId) return null;
    let where: string[] | null = null;
    let itemId: string | null = null;
    await ctx.deps.canvas!.change(r.docId, (doc) => {
      itemId = moveLinesTo(doc, r.capture!.lineIds, sectionId);
      where = docSections(doc).find((s) => s.id === sectionId)?.path ?? null;
    });
    if (!itemId || !where) return t("canvas.lineGone");
    r.capture = { ...r.capture, itemId };
    r.where = where;
    // Same buttons again, minus where it is now, so it can move on.
    const kb = await receiptKeyboard(ctx, String(ctx.match[1]), r.task !== undefined);
    await ctx.editMessageText(t("canvas.movedTo", { where: (where as string[]).join(" › ") }), {
      parse_mode: "HTML",
      reply_markup: openCanvas(ctx, kb),
    });
    return null;
  }),
);

/** "Make it a task" / "Make it a note": flips the capture and redraws the reply. */
async function flip(ctx: BotContext, task: boolean): Promise<void> {
  await withReceipt(ctx, async (r) => {
    if (!r.capture) return null;
    const opts = { now: nowMs(ctx), timeZone: ctx.user.timezone };
    let ok = false;
    await ctx.deps.canvas!.change(r.docId, (doc) => {
      ok = task ? makeTask(doc, r.capture!, opts) : makeNote(doc, r.capture!, opts);
    });
    if (!ok) return t("canvas.lineGone");
    r.task = task;
    const kb = await receiptKeyboard(ctx, String(ctx.match![1]), true);
    await ctx.editMessageText(landed(task, r.where), {
      parse_mode: "HTML",
      reply_markup: openCanvas(ctx, kb),
    });
    return null;
  });
}

canvasBot.callbackQuery(/^wt:(.+)$/, (ctx) => flip(ctx, true));
canvasBot.callbackQuery(/^wn:(.+)$/, (ctx) => flip(ctx, false));

canvasBot.callbackQuery(/^wd:(.+)$/, (ctx) =>
  withReceipt(ctx, async (r) => {
    if (!r.line) return null;
    let outcome = "gone";
    await ctx.deps.canvas!.change(r.docId, (doc) => {
      outcome = tickLine(doc, r.line!.itemId, r.line!.lineId, {
        now: nowMs(ctx),
        timeZone: ctx.user.timezone,
      });
    });
    return outcome === "gone" ? t("canvas.lineGone") : t("canvas.done");
  }),
);

canvasBot.callbackQuery(/^ws:(.+)$/, (ctx) =>
  withReceipt(ctx, async (r) => {
    if (!r.line) return null;
    await ctx.deps.canvas!.change(
      r.docId,
      (doc) => void snoozeLine(doc, r.line!.itemId, r.line!.lineId, nowMs(ctx)),
    );
    return t("canvas.snoozed");
  }),
);

/**
 * Done and +1h on reminders the worker sent. The worker can't share in-memory receipts with
 * the bot, so these buttons carry the notifications_sent row id, checked against the sender.
 */
async function onReminder(ctx: BotContext, act: "done" | "later"): Promise<void> {
  const id = Number(ctx.match?.[1]);
  const [row] = Number.isSafeInteger(id)
    ? await ctx.deps.db
        .select()
        .from(notificationsSent)
        .where(and(eq(notificationsSent.id, id), eq(notificationsSent.userId, ctx.user.id)))
    : [];
  if (!row || !ctx.deps.canvas) {
    await ctx.answerCallbackQuery({ text: t("canvas.expired") });
    return;
  }
  const canvas = ctx.deps.canvas;
  const docId = await canvas.docIdFor(ctx.user.id);
  let toast = t("canvas.snoozed");
  await canvas.change(docId, (doc) => {
    if (act === "later") {
      if (!snoozeLine(doc, row.itemId, row.lineId, nowMs(ctx))) toast = t("canvas.lineGone");
      return;
    }
    const outcome = tickLine(doc, row.itemId, row.lineId, {
      now: nowMs(ctx),
      timeZone: ctx.user.timezone,
    });
    toast = outcome === "gone" ? t("canvas.lineGone") : t("canvas.done");
  });
  await ctx.answerCallbackQuery({ text: toast });
  // The buttons did their job; keep the message, drop them.
  await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => {});
}

canvasBot.callbackQuery(/^wrd:(\d+)$/, (ctx) => onReminder(ctx, "done"));
canvasBot.callbackQuery(/^wrs:(\d+)$/, (ctx) => onReminder(ctx, "later"));
