// Where to send someone after they sign in.
//
// The middleware records the page a signed-out visitor asked for as
// ?next=<path and query>, so a developer who opens the CLI's approval link
// comes back to it, code and all, after signing in.
//
// Taking a redirect target from the URL is an open redirect unless it is
// checked: /sign-in?next=https://evil.example would hand a fresh session to a
// phishing page. Only same-site paths pass.

export const DEFAULT_SIGNED_IN_PATH = "/a/dashboard";

/** Any origin works here; it only has to be one no real path can escape to. */
const PROBE_ORIGIN = "https://varis.invalid";

/**
 * The path and query to redirect to, or null when `value` is missing or could
 * leave the site. Rejects absolute URLs, protocol-relative ones (//host), and
 * the backslash and whitespace tricks browsers normalise into them.
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/")) return null;
  if (value.startsWith("//") || value.startsWith("/\\")) return null;

  // Resolve against a fixed origin and check it stayed there. This catches
  // what the prefix checks miss, such as "/\t/evil.example", which a browser
  // strips to "//evil.example".
  let url: URL;
  try {
    url = new URL(value, PROBE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PROBE_ORIGIN) return null;

  return `${url.pathname}${url.search}${url.hash}`;
}
