import { DAY } from "@wisp/shared";

let skew = 0;

/** The canvas clock: real time plus the dev controls' skew. Use it instead of Date.now(). */
export const now = (): number => Date.now() + skew;

/** Dev controls: jump ahead by whole days, or back to real time with 0. */
export function setSkewDays(days: number): void {
  skew = days * DAY;
}

export const skewDays = (): number => Math.round(skew / DAY);
