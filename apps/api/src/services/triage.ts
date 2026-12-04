import {
  findOrCreateProject,
  learnedWords,
  listAreas,
  listOpenProjects,
  recordCorrection,
  type CaptureInput,
  type Db,
} from "@nutstash/db";
import { classify, parseHints, tokenize } from "@nutstash/shared";

type Fields = NonNullable<CaptureInput["fields"]>;

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Exact match first, then a unique prefix (so #hea finds Health). */
function matchByName<T extends { name: string }>(candidates: T[], tag: string): T | undefined {
  const wanted = normalize(tag);
  if (!wanted) return undefined;
  const exact = candidates.find((c) => normalize(c.name) === wanted);
  if (exact) return exact;
  const prefixed = candidates.filter((c) => normalize(c.name).startsWith(wanted));
  return wanted.length >= 2 && prefixed.length === 1 ? prefixed[0] : undefined;
}

/**
 * Rule-based triage at capture time, no AI involved:
 * explicit hints win, then keyword rules, then words learned from corrections.
 * Explicit #area / +project count as the user's own decision, so the item is confirmed.
 */
export async function triageText(
  db: Db,
  user: { id: number; timezone: string },
  rawText: string,
  now: Date,
): Promise<Fields> {
  const hints = parseHints(rawText, { now, timezone: user.timezone });
  const [areas, projects] = await Promise.all([
    listAreas(db, user.id),
    listOpenProjects(db, user.id),
  ]);

  const tags: string[] = [];
  let area = undefined as (typeof areas)[number] | undefined;
  for (const tag of hints.areaTags) {
    const match = matchByName(areas, tag);
    if (match && !area) area = match;
    else if (!match) tags.push(tag);
  }

  const title = hints.title || rawText.trim();
  const guess =
    area || hints.projectTags.length > 0
      ? {}
      : classify(title, {
          areas,
          projects,
          learned: await learnedWords(db, user.id, tokenize(title)),
        });

  let projectId = guess.projectId;
  const projectTag = hints.projectTags[0];
  if (projectTag) {
    const existing = matchByName(projects, projectTag);
    const inbox = areas.find((a) => a.name === "Inbox") ?? areas[0];
    const project =
      existing ?? (await findOrCreateProject(db, user.id, projectTag, (area ?? inbox)!.id));
    projectId = project.id;
    // The project decides the area unless the user named one.
    area ??= areas.find((a) => a.id === project.areaId);
  }

  const fields: Fields = {
    title,
    confirmed: Boolean(area) || Boolean(projectTag),
    tags,
  };
  const areaId = area?.id ?? guess.areaId;
  if (areaId !== undefined) fields.areaId = areaId;
  if (projectId !== undefined) fields.projectId = projectId;
  if (hints.estimateMin !== undefined) fields.estimateMin = hints.estimateMin;
  if (hints.energy) fields.energy = hints.energy;
  if (hints.dueAt) {
    fields.dueAt = hints.dueAt;
    fields.dueKind = hints.dueKind ?? "soft";
  }
  return fields;
}

/** The user filed an item somewhere: remember its words for next time. */
export async function learnFromCorrection(
  db: Db,
  userId: number,
  title: string,
  areaId: number,
  projectId: number | null,
) {
  await recordCorrection(db, userId, tokenize(title), areaId, projectId);
}
