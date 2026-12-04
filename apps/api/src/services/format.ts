/** Short, human dates in the user's timezone: "Sat 5 Dec" or "Mon 7 Dec, 17:00". */
export function formatDue(date: Date, timeZone: string, now = new Date()): string {
  const local = (d: Date, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, ...o }).format(d);
  const dayKey = (d: Date) => local(d, { dateStyle: "short" });
  const time = local(date, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const tomorrow = new Date(now.getTime() + 86_400_000);

  let day: string;
  if (dayKey(date) === dayKey(now)) day = "today";
  else if (dayKey(date) === dayKey(tomorrow)) day = "tomorrow";
  else day = local(date, { weekday: "short", day: "numeric", month: "short" });

  // 23:59 is how date-only dues are stored: no time to show.
  return time === "23:59" ? day : `${day}, ${time}`;
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h${m}m` : `${h}h`;
}
