import "server-only";
import { createSign } from "node:crypto";
import { githubAppSetting } from "./config";

// Talking to GitHub's REST API as the publishing app, with node:crypto and
// fetch alone: no Octokit.
//
// Two credentials:
//   the app JWT           proves the request comes from the app. Used only
//                         to mint installation tokens.
//   an installation token reads one installation's repositories and writes
//                         its check runs. Valid for an hour.
//
// https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app
// https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation

const GITHUB_API_URL = "https://api.github.com";

/** How long one GitHub call may take before it's abandoned. */
const GITHUB_TIMEOUT_MS = 10_000;

/** Re-mint an installation token when it has less than this left. */
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

/** A GitHub answer that wasn't a 2xx. Carries the status, never the body. */
export class GithubApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`GitHub answered ${status} for ${path}`);
    this.name = "GithubApiError";
  }
}

/**
 * One call to the GitHub REST API. `path` starts with a slash, such as
 * `/repos/ada/skills/check-runs`. Returns the parsed JSON, or null for a 204.
 */
export async function githubRequest<T>(
  path: string,
  options: { token: string; method?: "GET" | "POST" | "PATCH"; body?: unknown },
): Promise<T> {
  const response = await fetch(`${GITHUB_API_URL}${path}`, {
    method: options.method ?? "GET",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${options.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Varis",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });

  // The path, not the query: a query can carry a code.
  if (!response.ok) throw new GithubApiError(response.status, path.split("?")[0]);
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

/**
 * One call whose answer is raw bytes, such as a blob with the
 * application/vnd.github.raw+json media type.
 */
export async function githubRequestBytes(path: string, options: { token: string }): Promise<Uint8Array> {
  const response = await fetch(`${GITHUB_API_URL}${path}`, {
    headers: {
      Accept: "application/vnd.github.raw+json",
      Authorization: `Bearer ${options.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Varis",
    },
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
  if (!response.ok) throw new GithubApiError(response.status, path.split("?")[0]);
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * The app's JWT: RS256, issued 60 seconds in the past against clock drift,
 * and expiring after 9 minutes, under GitHub's 10-minute ceiling.
 */
export function createAppJwt(
  appId: string,
  privateKeyPem: string,
  now: Date = new Date(),
): string {
  const seconds = Math.floor(now.getTime() / 1000);
  const header = base64UrlJson({ alg: "RS256", typ: "JWT" });
  const payload = base64UrlJson({ iat: seconds - 60, exp: seconds + 9 * 60, iss: appId });
  const signature = createSign("RSA-SHA256")
    .update(`${header}.${payload}`)
    .sign(privateKeyPem, "base64url");
  return `${header}.${payload}.${signature}`;
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/**
 * Installation tokens this server instance already holds, by installation ID.
 * A warm function reuses one for its hour instead of minting one per push.
 */
const tokenCache = new Map<number, { token: string; expiresAt: number }>();

/** A token for one installation, minted with the app JWT when needed. */
export async function installationToken(
  installationId: number,
  now: Date = new Date(),
): Promise<string> {
  const cached = tokenCache.get(installationId);
  if (cached && cached.expiresAt - now.getTime() > TOKEN_REFRESH_MARGIN_MS) {
    return cached.token;
  }

  const jwt = createAppJwt(githubAppSetting("appId"), githubAppSetting("privateKey"), now);
  const minted = await githubRequest<{ token: string; expires_at: string }>(
    `/app/installations/${installationId}/access_tokens`,
    { token: jwt, method: "POST" },
  );

  tokenCache.set(installationId, {
    token: minted.token,
    expiresAt: Date.parse(minted.expires_at),
  });
  return minted.token;
}

/** Forgets cached tokens. For tests. */
export function clearInstallationTokens(): void {
  tokenCache.clear();
}

/** `owner/name` as a URL path, each part escaped. */
export function repositoryPath(fullName: string): string {
  return fullName.split("/").map(encodeURIComponent).join("/");
}
