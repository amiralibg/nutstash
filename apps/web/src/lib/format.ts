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
