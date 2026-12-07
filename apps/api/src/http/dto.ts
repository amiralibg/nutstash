import type { Me } from "@wisp/shared";
import type { User, WebDeps } from "./types.js";

export function toMe(user: User, deps: WebDeps): Me {
  return {
    id: user.id,
    telegramId: user.telegramId,
    firstName: user.firstName,
    timezone: user.timezone,
    timezoneConfirmed: user.timezoneConfirmed,
    language: user.language,
    morningAt: user.morningAt.slice(0, 5),
    eveningAt: user.eveningAt.slice(0, 5),
    quietStart: user.quietStart.slice(0, 5),
    quietEnd: user.quietEnd.slice(0, 5),
    dailyPicks: user.dailyPicks,
    aiEnabled: user.aiEnabled,
    aiBrief: user.aiBrief,
    aiProvider: deps.aiProvider,
  };
}
