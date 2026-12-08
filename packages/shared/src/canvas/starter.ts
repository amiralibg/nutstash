import { localDate } from "../triage/time.js";
import { addDays, at, DAY } from "./day.js";
import type { LegacyExport } from "./legacy.js";

/**
 * What a new canvas starts with: the usual sections (Inbox, Work with two projects, Life,
 * Health, Admin) and a few believable tasks, so it's clear from the first look how things
 * fit together. Everything is ordinary and can be changed or let go. It goes through the
 * import layout (`legacyToCanvas`), so it has the same room between things.
 */
interface StarterTask {
  title: string;
  /** Due in this many days (0 = today), at `hour` or by the end of the day. */
  in?: number;
  hour?: number;
  step?: string;
  done?: boolean;
}
interface StarterArea {
  name: string;
  tasks: StarterTask[];
  projects?: { name: string; tasks: StarterTask[] }[];
}

const STARTER: StarterArea[] = [
  {
    name: "Inbox",
    tasks: [
      { title: "call the dentist", in: 1 },
      { title: "reply to Sara about the trip" },
      { title: "try a short weekly review on Sundays" },
    ],
  },
  {
    name: "Work",
    tasks: [{ title: "prepare Monday's standup", in: 3 }],
    projects: [
      {
        name: "Landing page",
        tasks: [
          {
            title: "test and fix the landing page templates",
            in: 0,
            step: "list the sections that break on phones",
          },
          { title: "write the release notes" },
          { title: "ship the beta", done: true },
        ],
      },
      {
        name: "Side project",
        tasks: [
          { title: "research new content", in: 0, hour: 15 },
          { title: "draft three post ideas" },
        ],
      },
    ],
  },
  {
    name: "Life",
    tasks: [
      { title: "dinner with friends", in: 0, hour: 19 },
      { title: "book flights for March" },
      { title: "renew the passport" },
    ],
  },
  {
    name: "Health",
    tasks: [
      { title: "a 30 minute run", in: 1, hour: 8 },
      { title: "stretch after lunch" },
      { title: "book a check-up" },
    ],
  },
  {
    name: "Admin",
    tasks: [
      { title: "pay the rent", in: 0 },
      { title: "file last month's receipts" },
      { title: "cancel the unused subscription" },
    ],
  },
];

/** The starter canvas as an export for `legacyToCanvas`. */
export function starterExport(now: number, timeZone: string): LegacyExport {
  const iso = (t: number) => new Date(t).toISOString();
  const today = localDate(timeZone, new Date(now));
  const out: LegacyExport = {
    format: "wisp-starter",
    profile: { timezone: timeZone },
    areas: [],
    projects: [],
    projectNotes: [],
    items: [],
  };
  let id = 1;
  const add = (areaId: number, projectId: number | null, t: StarterTask) => {
    const due =
      t.in === undefined
        ? null
        : t.hour === undefined
          ? at(timeZone, addDays(today, t.in), 23, 59)
          : at(timeZone, addDays(today, t.in), t.hour);
    out.items.push({
      id: id++,
      title: t.title,
      firstStep: t.step ?? null,
      status: t.done ? "done" : "next",
      areaId,
      projectId,
      parentId: null,
      dueAt: due ? iso(Math.max(due, now + 60_000)) : null,
      createdAt: iso(now - DAY),
      updatedAt: iso(now),
      doneAt: t.done ? iso(now - DAY / 2) : null,
    });
  };
  STARTER.forEach((a, i) => {
    const areaId = i + 1;
    out.areas.push({ id: areaId, name: a.name, sort: i });
    a.tasks.forEach((t) => add(areaId, null, t));
    for (const p of a.projects ?? []) {
      const projectId = 100 + out.projects.length;
      out.projects.push({ id: projectId, areaId, name: p.name, status: "active" });
      p.tasks.forEach((t) => add(areaId, projectId, t));
    }
  });
  return out;
}
