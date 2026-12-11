import "server-only";

// The GitHub app's settings, from the environment.
//
// This is Varis's GitHub App, which reads the repositories a creator connects
// and reports on their commits. It's separate from the app behind GitHub
// sign-in (GITHUB_SIGNIN_APP_CLIENT_ID, read by Supabase Auth): sign-in checks
// who someone is; this one reads code. Register it with read-only Contents and
// Metadata, read and write Checks, the events app/api/webhooks/github/route.ts
// handles, and GITHUB_APP_CALLBACK_PATH (lib/github/connect-paths.ts) as its
// callback URL.
//
// Two secrets. The client secret is issued by GitHub and also signs the
// connect state (connect.ts); the webhook secret is chosen by us, entered on
// GitHub, and checks every delivery. They stay apart because the webhook
// secret guards the costlier forgery, a fake push, and never leaves Varis,
// while the client secret goes to GitHub on every connection.

export type GithubAppConfig = {
  /** The app's numeric ID: the issuer of its JWTs. */
  appId: string;
  /** The app's private key, PEM. Signs the app JWT. */
  privateKey: string;
  /** Signs every webhook delivery (X-Hub-Signature-256). */
  webhookSecret: string;
  /** The app's URL name, for github.com/apps/<slug>/installations/new. */
  slug: string;
  /** The app's OAuth client, for the user check after an install. */
  clientId: string;
  /** Also the root of the connect state's signing key. */
  clientSecret: string;
};

const ENV = {
  appId: "GITHUB_APP_ID",
  privateKey: "GITHUB_APP_PRIVATE_KEY",
  webhookSecret: "GITHUB_APP_WEBHOOK_SECRET",
  slug: "GITHUB_APP_SLUG",
  clientId: "GITHUB_APP_CLIENT_ID",
  clientSecret: "GITHUB_APP_CLIENT_SECRET",
} as const satisfies Record<keyof GithubAppConfig, string>;

/**
 * One setting by name. Throws when it's unset, naming the variable, so a
 * missing secret fails loudly at the first request that needs it.
 */
export function githubAppSetting(key: keyof GithubAppConfig): string {
  const name = ENV[key];
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  // Vercel and .env files often hold a PEM on one line with literal \n.
  return key === "privateKey" ? value.replace(/\\n/g, "\n") : value;
}
