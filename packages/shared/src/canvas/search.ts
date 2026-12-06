/** One searchable line. */
export interface SearchEntry {
  readonly itemId: string;
  readonly lineId: string | null;
  readonly text: string;
  readonly archived: boolean;
}

export interface SearchHit extends SearchEntry {
  readonly score: number;
  /** [start, end) ranges of matched characters in `text`, for highlighting. */
  readonly ranges: readonly (readonly [number, number])[];
}

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Searches lines: every word of the query must appear. Word starts score higher than
 * matches inside words, shorter lines higher than long ones, live lines above archived.
 */
export function searchLines(
  entries: Iterable<SearchEntry>,
  query: string,
  limit = 30,
): SearchHit[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: SearchHit[] = [];
  for (const e of entries) {
    // Ignore the task box, heading mark or step arrow at the start.
    const prefix = /^\s*(?:\[[ xX]?\]|#|→)?\s*/.exec(e.text)![0].length;
    const hay = fold(e.text.slice(prefix));
    let score = 0;
    const ranges: [number, number][] = [];
    let ok = true;
    for (const w of words) {
      const i = hay.indexOf(w);
      if (i < 0) {
        ok = false;
        break;
      }
      const atWordStart = i === 0 || /[\s\p{P}]/u.test(hay[i - 1]!);
      score += atWordStart ? 3 : 1;
      if (hay.startsWith(w)) score += 2;
      ranges.push([prefix + i, prefix + i + w.length]);
    }
    if (!ok) continue;
    score -= Math.min(2, hay.length / 120);
    if (e.archived) score -= 3;
    hits.push({ ...e, score, ranges });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
