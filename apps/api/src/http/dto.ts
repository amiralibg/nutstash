import { getArea, getItem, getProject, type Db, type Item } from "@nutstash/db";
import type { Me, Task } from "@nutstash/shared";
import type { User, WebDeps } from "./types.js";

export async function toTask(db: Db, userId: number, item: Item): Promise<Task> {
  const [area, project, parent] = await Promise.all([
    item.areaId ? getArea(db, userId, item.areaId) : undefined,
    item.projectId ? getProject(db, userId, item.projectId) : undefined,
    item.parentId ? getItem(db, userId, item.parentId) : undefined,
  ]);
  return {
    id: item.id,
    title: item.title,
    rawText: item.rawText,
    status: item.status,
    kind: item.kind,
    notes: item.notes,
    archivedAt: item.archivedAt?.toISOString() ?? null,
    firstStep: item.firstStep,
    estimateMin: item.estimateMin,
    energy: item.energy,
    dueAt: item.dueAt?.toISOString() ?? null,
    dueKind: item.dueKind,
    skipCount: item.skipCount,
    confirmed: item.confirmed,
    tags: item.tags,
    source: item.source,
    sourceUrl: item.sourceRef?.url ?? null,
    sourceFrom: item.sourceRef?.fromName ?? null,
    aiSuggested: Boolean(item.aiSuggestion),
    createdAt: item.createdAt.toISOString(),
    snoozedUntil: item.snoozedUntil?.toISOString() ?? null,
    doneAt: item.doneAt?.toISOString() ?? null,
    area: area ? { id: area.id, name: area.name, emoji: area.emoji } : null,
    project: project ? { id: project.id, name: project.name } : null,
    parent: parent ? { id: parent.id, title: parent.title } : null,
  };
}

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
    aiProvider: deps.aiProvider,
  };
}
