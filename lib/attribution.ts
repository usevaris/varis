// First-touch sign-up attribution.
//
// Marketing links carry utm_source, utm_medium, and utm_campaign. The proxy
// stores the first set a visitor arrives with in the varis_utm cookie and
// never overwrites it. Signing up copies the cookie into public.users: the
// email form through user metadata, read by handle_new_user, and GitHub
// through record_signup_utm in the OAuth callback.
//
// The cookie is readable from the browser, because the email form signs up
// from the browser. Nothing here is a secret, and the values are attribution
// only: anyone can set them.

export const UTM_COOKIE = "varis_utm";

/** 30 days, in seconds. */
export const UTM_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign"] as const;

/** The 100 matches the check constraints on public.users. */
const MAX_UTM_LENGTH = 100;

export type Utm = Partial<Record<(typeof UTM_KEYS)[number], string>>;

/**
 * The utm_ tags in a URL's query, trimmed and cut to 100 characters, or null
 * when it has none. A blank tag counts as absent. Lowercasing happens in the
 * database, so every path cleans the same way.
 */
export function utmFromSearchParams(params: URLSearchParams): Utm | null {
  const utm: Utm = {};
  for (const key of UTM_KEYS) {
    const value = params.get(key)?.trim().slice(0, MAX_UTM_LENGTH);
    if (value) utm[key] = value;
  }
  return Object.keys(utm).length > 0 ? utm : null;
}

/**
 * The tags stored in the varis_utm cookie, or {} when the cookie is missing
 * or isn't what the proxy wrote. Keeps only the three keys, and only string
 * values.
 */
export function utmFromCookie(raw: string | undefined): Utm {
  if (!raw) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {};
  }

  const utm: Utm = {};
  for (const key of UTM_KEYS) {
    const value = (parsed as Record<string, unknown>)[key];
    if (typeof value === "string") utm[key] = value;
  }
  return utm;
}

/**
 * The raw varis_utm value from a `document.cookie` string, decoded. Next.js
 * URL-encodes cookie values when it sets them.
 */
export function utmCookieValue(cookieHeader: string): string | undefined {
  for (const pair of cookieHeader.split(";")) {
    const separator = pair.indexOf("=");
    if (separator === -1) continue;
    if (pair.slice(0, separator).trim() !== UTM_COOKIE) continue;
    try {
      return decodeURIComponent(pair.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}
