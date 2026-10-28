export function formatDateTime(
  value: string | null,
  { time = true, year = false }: { time?: boolean; year?: boolean } = {},
): string {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    ...(year ? { year: "numeric" } : {}),
    month: "short",
    day: "numeric",
    ...(time ? { hour: "2-digit", minute: "2-digit", second: "2-digit" } : {}),
  });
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
