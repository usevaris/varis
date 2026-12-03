/**
 * Every date and time the dashboard shows, in one form: YYYY-MM-DD;
 * HH:MM:SS, to the second, in the viewer's own time zone. A dash when there's
 * none, such as a call that hasn't finished.
 */
export function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}; ` +
    `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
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
