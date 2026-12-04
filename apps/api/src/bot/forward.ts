import type { SourceRef } from "@nutstash/db";
import type { Message, MessageOrigin } from "grammy/types";

/** Display name of whoever the message was forwarded from. */
export function originName(origin: MessageOrigin): string {
  switch (origin.type) {
    case "user":
      return [origin.sender_user.first_name, origin.sender_user.last_name]
        .filter(Boolean)
        .join(" ");
    case "hidden_user":
      return origin.sender_user_name;
    case "chat":
      return origin.sender_chat.title ?? origin.author_signature ?? "a chat";
    case "channel":
      return origin.chat.title ?? "a channel";
  }
}

/**
 * Link back to the original message. Telegram only allows this for channels
 * and supergroups; private chats and users have no public message links.
 */
export function originUrl(origin: MessageOrigin): string | undefined {
  if (origin.type !== "channel") return undefined;
  const { chat, message_id } = origin;
  if (chat.username) return `https://t.me/${chat.username}/${message_id}`;
  // Private channel ids look like -1001234567890; t.me/c links drop the -100 prefix.
  const internalId = String(chat.id).replace(/^-100/, "");
  return `https://t.me/c/${internalId}/${message_id}`;
}

export function forwardSourceRef(message: Message, origin: MessageOrigin): SourceRef {
  const url = originUrl(origin);
  return {
    chatId: message.chat.id,
    messageId: message.message_id,
    fromName: originName(origin),
    ...(url && { url }),
  };
}

/** What kind of attachment a message carries, for items that arrive without text. */
export function attachmentLabel(message: Message): string | undefined {
  if (message.photo) return "photo";
  if (message.video) return "video";
  if (message.voice) return "voice note";
  if (message.audio) return "audio";
  if (message.document) return message.document.file_name ?? "document";
  if (message.sticker) return "sticker";
  if (message.location) return "location";
  if (message.contact) return "contact";
  if (message.poll) return "poll";
  return undefined;
}
