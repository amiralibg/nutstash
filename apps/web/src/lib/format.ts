/** "today", "tomorrow, 17:00", "Mon 7 Dec" in the user's timezone. Mirrors the bot. */
export function formatDue(iso: string, timeZone: string, now = new Date()): string {
  const date = new Date(iso);
  const local = (d: Date, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, ...o }).format(d);
  const dayKey = (d: Date) => local(d, { dateStyle: "short" });
  const time = local(date, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  let day: string;
  if (dayKey(date) === dayKey(now)) day = "today";
  else if (dayKey(date) === dayKey(new Date(now.getTime() + 86_400_000))) day = "tomorrow";
  else day = local(date, { weekday: "short", day: "numeric", month: "short" });
  return time === "23:59" ? day : `${day}, ${time}`;
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h${m}m` : `${h}h`;
}

export function formatToday(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(now);
}

/** Wall-clock parts of a moment in a timezone. */
function wallClock(date: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return parts as Record<"year" | "month" | "day" | "hour" | "minute", string>;
}

/** ISO moment → the value of an `<input type="datetime-local">` in the user's timezone. */
export function toZonedInput(iso: string, timeZone: string): string {
  const p = wallClock(new Date(iso), timeZone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** `<input type="datetime-local">` value, read in the user's timezone → ISO moment. */
export function fromZonedInput(value: string, timeZone: string): string {
  const [date, time = "00:00"] = value.split("T");
  const [y, mo, d] = date!.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wanted = Date.UTC(y!, mo! - 1, d, h, mi);
  // Guess, see what wall clock that gives in the zone, and correct by the difference.
  // Twice, so a guess that lands across a DST change settles.
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const p = wallClock(new Date(guess), timeZone);
    const seen = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    guess += wanted - seen;
  }
  return new Date(guess).toISOString();
}
