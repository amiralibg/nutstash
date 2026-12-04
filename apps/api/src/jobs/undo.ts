import { getItem, users } from "@nutstash/db";
import { eq } from "drizzle-orm";
import { captureKeyboard, loadItemView } from "../bot/keyboards.js";
import type { DropUndoJob } from "./queue.js";
import type { JobDeps } from "./triage.js";

/** The Undo button only lives for a minute; afterwards the item is just kept. */
export async function runDropUndo(deps: JobDeps, job: DropUndoJob) {
  const [user] = await deps.db.select().from(users).where(eq(users.id, job.userId));
  const item = user ? await getItem(deps.db, user.id, job.itemId) : undefined;
  if (!user || !item) return; // undone already
  const view = await loadItemView(deps.db, user, item, deps.now?.() ?? new Date());
  try {
    await deps.telegram.editMessageReplyMarkup(job.chatId, job.messageId, {
      reply_markup: captureKeyboard(view, { showUndo: false }),
    });
  } catch (err) {
    deps.logger.debug({ err, itemId: item.id }, "could not drop Undo button");
  }
}
