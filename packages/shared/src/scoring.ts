// Picks the one task to show. Deterministic and explainable: every point has a reason,
// and the strongest reason is shown to the user. No AI involved.

import type { Energy } from "./triage/hints.js";

export type Candidate = {
  id: number;
  status: "inbox" | "next" | "doing";
  energy: Energy | null;
  estimateMin: number | null;
  dueAt: Date | null;
  dueKind: "soft" | "deadline" | null;
  skipCount: number;
  createdAt: Date;
};

export type Reason =
  | "overdueDeadline"
  | "dueSoon"
  | "dueToday"
  | "planned"
  | "rolledOver"
  | "started"
  | "energyMatch"
  | "waiting"
  | "fresh";

export type Scored = { candidate: Candidate; score: number; reasons: Reason[] };

export type ScoringContext = {
  now: Date;
  /** The user's energy right now, if they told us today. */
  energy?: Energy | undefined;
  /** Items in today's plan. */
  planned?: ReadonlySet<number>;
  /** Unfinished items from yesterday's plan. */
  rolledOver?: ReadonlySet<number>;
};

const HOUR = 3_600_000;
const LEVEL: Record<Energy, number> = { low: 0, med: 1, high: 2 };

export function scoreCandidate(c: Candidate, ctx: ScoringContext): Scored {
  const parts: Array<[Reason, number]> = [];
  const now = ctx.now.getTime();

  if (c.dueAt) {
    const hoursLeft = (c.dueAt.getTime() - now) / HOUR;
    if (c.dueKind === "deadline" && hoursLeft < 0) parts.push(["overdueDeadline", 1000]);
    else if (c.dueKind === "deadline" && hoursLeft <= 24) parts.push(["dueSoon", 120]);
    else if (hoursLeft <= 24)
      parts.push(["dueToday", 60]); // soft dates, including past ones
    else if (c.dueKind === "deadline" && hoursLeft <= 72) parts.push(["dueSoon", 40]);
  }
  if (ctx.planned?.has(c.id)) parts.push(["planned", 80]);
  if (ctx.rolledOver?.has(c.id)) parts.push(["rolledOver", 15]);
  if (c.status === "doing") parts.push(["started", 30]);

  if (ctx.energy && c.energy) {
    const gap = LEVEL[c.energy] - LEVEL[ctx.energy];
    if (gap === 0) parts.push(["energyMatch", 25]);
    else if (gap > 0) parts.push(["energyMatch", -25 * gap]); // too demanding right now
  } else if (ctx.energy === "low" && c.estimateMin !== null && c.estimateMin <= 15) {
    parts.push(["energyMatch", 15]); // small things suit low energy
  }

  const days = (now - c.createdAt.getTime()) / (24 * HOUR);
  if (days >= 3) parts.push(["waiting", Math.min(Math.floor(days), 14)]);
  else parts.push(["fresh", 1]);

  const skipPenalty = c.skipCount * 15;
  const score = parts.reduce((sum, [, points]) => sum + points, 0) - skipPenalty;
  const reasons = parts
    .filter(([, points]) => points > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([reason]) => reason);
  return { candidate: c, score, reasons };
}

/** Highest score first; ties go to the older item so nothing starves. */
export function rankCandidates(candidates: Candidate[], ctx: ScoringContext): Scored[] {
  return candidates
    .map((c) => scoreCandidate(c, ctx))
    .sort(
      (a, b) =>
        b.score - a.score || a.candidate.createdAt.getTime() - b.candidate.createdAt.getTime(),
    );
}
