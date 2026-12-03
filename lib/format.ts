const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * A moment as people say it, relative to `now`: "Just now", "5 mins ago",
 * "Yesterday", "Last week", "2 yrs ago", and the same forwards for a moment
 * still to come ("Tomorrow", "In 3 days"). Days count by the calendar in the
 * viewer's time zone, so 11 pm last night is "Yesterday", not "2 hrs ago".
 * Hovering shows the exact moment; see formatExactDateTime.
 */
export function formatRelativeTime(value: string, now = new Date()): string {
  const then = new Date(value);
  const future = then.getTime() > now.getTime();
  const seconds = Math.abs(now.getTime() - then.getTime()) / 1000;
  const days = Math.abs(calendarDay(now) - calendarDay(then));

  const ago = (n: number, unit: string) => {
    const amount = `${n} ${unit}${n === 1 ? "" : "s"}`;
    return future ? `In ${amount}` : `${amount} ago`;
  };
  const near = (last: string, next: string) => future ? next : last;

  if (seconds < 60) return future ? "In a moment" : "Just now";
  if (seconds < 3600) return ago(Math.floor(seconds / 60), "min");
  if (days === 0) return ago(Math.floor(seconds / 3600), "hr");
  if (days === 1) return near("Yesterday", "Tomorrow");
  if (days < 7) return ago(days, "day");
  if (days < 14) return near("Last week", "Next week");
  if (days < 30) return ago(Math.floor(days / 7), "week");

  const months = Math.abs(
    (now.getFullYear() - then.getFullYear()) * 12 +
      now.getMonth() - then.getMonth(),
  );
  if (months < 12) {
    return months <= 1 ? near("Last month", "Next month") : ago(months, "mo");
  }
  const years = Math.floor(months / 12);
  return years === 1 ? near("Last year", "Next year") : ago(years, "yr");
}

/**
 * A moment in full, in the viewer's time zone, such as
 * "3 Dec 2026 at 12:44:53". The tooltip behind every relative time.
 */
export function formatExactDateTime(value: string): string {
  const d = new Date(value);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} at ` +
    `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** Days since the epoch, counted at local midnight. */
function calendarDay(d: Date): number {
  return Math.round(
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() /
      86_400_000,
  );
}

/**
 * An OAuth client's identity as people read it: the host of its client_id
 * URL, such as claude.ai. The client's name is self-written; the host isn't.
 */
export function formatClientHost(clientId: string): string {
  try {
    return new URL(clientId).host;
  } catch {
    return clientId;
  }
}

/**
 * A person's name for display: first and last joined by a space, skipping
 * either when missing or blank. "" when both are, so each caller picks its
 * own fallback, such as the email address. Never prints null or undefined.
 */
export function formatFullName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
): string {
  return [firstName, lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}
