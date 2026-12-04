import { describe, expect, it } from "vitest";
import { rankCandidates, scoreCandidate, type Candidate } from "./scoring.js";

const now = new Date("2026-12-04T10:00:00Z");
const hoursFromNow = (h: number) => new Date(now.getTime() + h * 3_600_000);
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

let nextId = 1;
const item = (over: Partial<Candidate> = {}): Candidate => ({
  id: nextId++,
  status: "next",
  energy: null,
  estimateMin: null,
  dueAt: null,
  dueKind: null,
  skipCount: 0,
  createdAt: daysAgo(1),
  ...over,
});

describe("scoreCandidate", () => {
  it("puts a missed deadline above everything", () => {
    const missed = item({ dueAt: hoursFromNow(-2), dueKind: "deadline" });
    const planned = item({ status: "doing" });
    const [first] = rankCandidates([planned, missed], { now, planned: new Set([planned.id]) });
    expect(first!.candidate.id).toBe(missed.id);
    expect(first!.reasons[0]).toBe("overdueDeadline");
  });

  it("orders due soon > planned > energy match > age", () => {
    const old = item({ createdAt: daysAgo(10) });
    const fits = item({ energy: "low" });
    const planned = item();
    const due = item({ dueAt: hoursFromNow(5), dueKind: "deadline" });
    const ranked = rankCandidates([old, fits, planned, due], {
      now,
      energy: "low",
      planned: new Set([planned.id]),
    });
    expect(ranked.map((r) => r.candidate.id)).toEqual([due.id, planned.id, fits.id, old.id]);
  });

  it("treats a past soft date as due today, without urgency", () => {
    const soft = scoreCandidate(item({ dueAt: hoursFromNow(-30), dueKind: "soft" }), { now });
    expect(soft.reasons[0]).toBe("dueToday");
    expect(soft.score).toBeLessThan(1000);
  });

  it("holds back demanding tasks when energy is low", () => {
    const hard = scoreCandidate(item({ energy: "high" }), { now, energy: "low" });
    const easy = scoreCandidate(item({ energy: "low" }), { now, energy: "low" });
    expect(hard.score).toBeLessThan(easy.score);
  });

  it("lets skipped tasks sink", () => {
    const skipped = item({ skipCount: 2, createdAt: daysAgo(10) });
    const fresh = item({ createdAt: daysAgo(4) });
    expect(rankCandidates([skipped, fresh], { now })[0]!.candidate.id).toBe(fresh.id);
  });

  it("breaks ties by age", () => {
    const newer = item({ createdAt: daysAgo(0.5) });
    const older = item({ createdAt: daysAgo(1) });
    expect(rankCandidates([newer, older], { now })[0]!.candidate.id).toBe(older.id);
  });
});
