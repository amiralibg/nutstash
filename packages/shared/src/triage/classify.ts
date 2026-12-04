// Area/project guessing without AI: keyword rules first, then a small word-count
// model learned from the user's own corrections. Pure and deterministic.

const STOPWORDS = new Set(
  `the and for with that this from have has had not but you your are was were will would can could
  should about into onto over under then than them they their there here what when where which who
  why how all any some just also very more most need needs make made get got its it's out off our
  ours let lets please todo task tasks thing things today tomorrow week next`.split(/\s+/),
);

/** Significant lowercase words: 3+ letters, no stopwords, no pure numbers. */
export function tokenize(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'_-]*/gu) ?? [];
  return [...new Set(words.filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w)))];
}

export type ClassifyArea = { id: number; name: string; keywords: string[] };
export type ClassifyProject = { id: number; areaId: number; name: string; keywords: string[] };
/** How often a word appeared on items the user filed under an area (and project). */
export type LearnedWord = { word: string; areaId: number; projectId: number | null; count: number };

export type Guess = {
  areaId?: number;
  projectId?: number;
  via?: "rule" | "learned";
};

const containsPhrase = (haystack: string, phrase: string) => {
  const p = phrase.trim().toLowerCase();
  if (!p) return false;
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u").test(haystack);
};

/** Picks the highest score if it is clearly ahead of the runner-up. */
function confidentWinner(scores: Map<number, number>, minScore: number): number | undefined {
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  if (!best || best[1] < minScore) return undefined;
  if (second && best[1] < second[1] * 2) return undefined;
  return best[0];
}

export function classify(
  text: string,
  context: { areas: ClassifyArea[]; projects: ClassifyProject[]; learned: LearnedWord[] },
): Guess {
  const lower = text.toLowerCase();

  // 1. Rules: a project's name or keyword, then an area keyword.
  for (const project of context.projects) {
    if ([project.name, ...project.keywords].some((k) => containsPhrase(lower, k))) {
      return { projectId: project.id, areaId: project.areaId, via: "rule" };
    }
  }
  for (const area of context.areas) {
    if (area.keywords.some((k) => containsPhrase(lower, k)))
      return { areaId: area.id, via: "rule" };
  }

  // 2. Learned word counts. Each word votes, weighted by how specific it is.
  const words = new Set(tokenize(text));
  const relevant = context.learned.filter((l) => words.has(l.word));
  if (relevant.length === 0) return {};

  const totals = new Map<string, number>();
  for (const l of relevant) totals.set(l.word, (totals.get(l.word) ?? 0) + l.count);

  const areaScores = new Map<number, number>();
  const projectScores = new Map<number, number>();
  for (const l of relevant) {
    const share = l.count / totals.get(l.word)!;
    // Words seen once count half: one correction is a hint, not a rule.
    const weight = share * Math.min(1, l.count / 2);
    areaScores.set(l.areaId, (areaScores.get(l.areaId) ?? 0) + weight);
    if (l.projectId !== null) {
      projectScores.set(l.projectId, (projectScores.get(l.projectId) ?? 0) + weight);
    }
  }

  const areaId = confidentWinner(areaScores, 1);
  if (areaId === undefined) return {};
  const projectId = confidentWinner(projectScores, 1);
  const project = context.projects.find((p) => p.id === projectId && p.areaId === areaId);
  return { areaId, ...(project && { projectId: project.id }), via: "learned" };
}
