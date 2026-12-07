// The dashboard paths of the GitHub connection, without the server-only code
// in connect.ts, so a client component can link to them. How the connection
// works is in connect.ts.

/** Where every Connect GitHub button links. */
export const GITHUB_CONNECT_START_PATH = "/a/github/connect";

/** Where GitHub sends the user after an install: the app's setup URL. */
export const GITHUB_APP_SETUP_PATH = "/a/github/setup";

/** Where GitHub's OAuth page sends the user: the app's callback URL. */
export const GITHUB_APP_CALLBACK_PATH = "/a/github/callback";

/** The href for a Connect GitHub button on `fromPath`. */
export function githubConnectHref(fromPath: string): string {
  return `${GITHUB_CONNECT_START_PATH}?next=${encodeURIComponent(fromPath)}`;
}
