/** True under `next dev`; Next sets NODE_ENV to production for every build. */
const IS_LOCAL_DEV = process.env.NODE_ENV === "development";
/**
 * Public hostname of the Varis API. Reference this, never the literal string.
 *
 * Under `next dev` it is api.localhost, which resolves to this machine, so
 * http://api.localhost:3000/v1/... behaves like production: next.config.ts
 * rewrites it into app/api, and proxy.ts lets it through. A hostname only,
 * never a port: Next compares host rules against the Host header with its
 * port removed, so "api.localhost:3000" would never match.
 */
export const VARIS_API_HOST = IS_LOCAL_DEV ? "api.localhost" : "api.usevaris.com";

/** The API origin: plain http and the dev server's port under `next dev`. */
export const VARIS_API_BASE_URL = IS_LOCAL_DEV
  ? `http://${VARIS_API_HOST}:3000`
  : `https://${VARIS_API_HOST}`;

/**
 * Public hostname of the dashboard, where a developer approves `varis login`.
 * Reference this, never the literal string.
 */
export const VARIS_APP_HOST = "usevaris.com";

/**
 * The dashboard origin, for links the API hands out (CLI sign-in, funding
 * links, Stripe return URLs). Under `next dev` it is the local app, so a CLI
 * pointed at localhost is sent to the local approval page.
 */
export const VARIS_APP_URL = IS_LOCAL_DEV
  ? "http://localhost:3000"
  : `https://${VARIS_APP_HOST}`;

/**
 * Where the CLI sends the developer to approve a sign-in (RFC 8628). Under
 * /a/authorisation so the agent consent screen can sit beside it at
 * /a/authorisation/agent.
 */
export const DEVICE_VERIFICATION_URL =
  `${VARIS_APP_URL}/a/authorisation/device`;

/**
 * The API's /v1 routes, as OAuth and MCP advertise them. On the API host the
 * rewrite in next.config.ts serves them from app/api/v1. Under `next dev`
 * these stay at their file path, /api/v1, on localhost:3000, so local OAuth
 * sign-ins and MCP configs keep working; api.localhost:3000/v1 answers too.
 */
export const API_V1_URL = IS_LOCAL_DEV
  ? "http://localhost:3000/api/v1"
  : `${VARIS_API_BASE_URL}/v1`;

/**
 * The OAuth authorisation server's issuer: the `iss` on every authorisation
 * response and the base of its metadata URL. The local app under `next dev`,
 * so Claude Code can sign in against it.
 */
export const OAUTH_ISSUER = IS_LOCAL_DEV
  ? "http://localhost:3000"
  : VARIS_API_BASE_URL;

/**
 * The MCP server, as an OAuth protected resource (RFC 8707). The URL a user
 * pastes into their client, and the only resource an OAuth token works at.
 */
export const MCP_RESOURCE_URL = `${API_V1_URL}/mcp`;

export const OAUTH_AUTHORIZATION_ENDPOINT = `${API_V1_URL}/oauth/authorize`;
export const OAUTH_TOKEN_ENDPOINT = `${API_V1_URL}/oauth/token`;

/**
 * Protected resource metadata (RFC 9728): the well-known prefix, then the
 * resource's path. The MCP server's 401 points here.
 */
export const MCP_RESOURCE_METADATA_URL =
  `${OAUTH_ISSUER}/.well-known/oauth-protected-resource${
    new URL(MCP_RESOURCE_URL).pathname
  }`;

/**
 * Where the docs app (usevaris/docs) runs. Vercel domains are hostnames, so
 * usevaris.com/docs can't point at the docs project directly: usevaris.com
 * belongs to this app, and next.config.ts forwards /docs to this origin.
 * Bare origin only, no path or trailing slash: https://….vercel.app/docs/
 * would request /docs//docs, which the docs app redirects to /docs/docs,
 * looping forever.
 */
export const VARIS_DOCS_ORIGIN = IS_LOCAL_DEV
  ? "http://localhost:3001"
  : "https://varis-docs.vercel.app";

/**
 * The public docs, on this app's own origin: next.config.ts forwards /docs
 * to VARIS_DOCS_ORIGIN, so a relative link works in production and under
 * `next dev`.
 */
export const DOCS_PATH = "/docs";

/** The usevaris organisation on GitHub: the SDK, the CLI, and the docs. */
export const GITHUB_URL = "https://github.com/usevaris";

/**
 * Where users ask questions and get answers: the organisation's GitHub
 * Discussions. The UI calls it Community.
 */
export const COMMUNITY_URL = "https://github.com/orgs/usevaris/discussions";

/** Varis on X (Twitter): @_usevaris. */
export const X_URL = "https://x.com/_usevaris";

/**
 * Feedback opens an issue on the public docs repository, because the app's
 * own repository is private and the public can't file issues there.
 */
export const FEEDBACK_URL = "https://github.com/usevaris/docs/issues/new";

/** Fixed credit rate: 500 credits is $0.05, so one credit is $0.0001. */
export const CREDITS_PER_USD = 10_000;

/** A top-up is $15 to $2,000, in whole cents. */
export const TOP_UP_MIN_CENTS = 1_500;
export const TOP_UP_MAX_CENTS = 200_000;

/**
 * A grant coupon is worth at most $100, in whole cents. The database checks
 * it again in private.grant_coupons.
 */
export const GRANT_COUPON_MAX_CENTS = 10_000;

/** The expiry presets the coupon mint modal offers, in days. */
export const GRANT_COUPON_EXPIRY_PRESET_DAYS = [
  7,
  14,
  30,
  90,
  180,
  365,
] as const;

/** The amounts offered as one-tap buttons, in cents. */
export const TOP_UP_PRESET_CENTS = [
  2_500,
  5_000,
  10_000,
  50_000,
  100_000,
] as const;

/**
 * Below this, the dashboard warns that a balance is running out. $10, which is
 * a few hundred calls at typical prices — enough warning to top up before an
 * agent starts failing mid-task.
 */
export const LOW_BALANCE_CREDITS = 30_000;

/** Window for the "last 7 days" metrics on the dashboard home. */
export const ACTIVITY_WINDOW_DAYS = 7;

/**
 * Bearer token prefixes, as private.generate_secret writes them. Each marks a
 * secret wherever it appears: the gateway reads them to route a credential,
 * and lib/error-reporting.ts redacts anything that starts with one.
 */
export const DEVICE_TOKEN_PREFIX = "var_dt_";
export const AGENT_KEY_PREFIX = "var_ak_";
export const OAUTH_ACCESS_TOKEN_PREFIX = "var_oat_";
export const CREDENTIAL_PREFIXES = [
  DEVICE_TOKEN_PREFIX,
  AGENT_KEY_PREFIX,
  OAUTH_ACCESS_TOKEN_PREFIX,
] as const;
