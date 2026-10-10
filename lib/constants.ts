/**
 * Public hostname of the Varis API. Reference this, never the literal string.
 */
export const VARIS_API_HOST = "api.usevaris.com";

export const VARIS_API_BASE_URL = `https://${VARIS_API_HOST}`;

/**
 * Public hostname of the dashboard, where a developer approves `varis login`.
 * Reference this, never the literal string.
 */
export const VARIS_APP_HOST = "usevaris.com";

/**
 * The dashboard origin. VARIS_APP_URL overrides it for local development, so
 * a CLI pointed at localhost is sent to the local approval page.
 */
export const VARIS_APP_URL = process.env.VARIS_APP_URL ??
  `https://${VARIS_APP_HOST}`;

/**
 * Where the CLI sends the developer to approve a sign-in (RFC 8628). Under
 * /authorisation so the agent consent screen can sit beside it at
 * /authorisation/agent.
 */
export const DEVICE_VERIFICATION_URL = `${VARIS_APP_URL}/authorisation/device`;

/**
 * Origin of the docs app (usevaris/docs), which next.config.ts proxies at
 * usevaris.com/docs. Its own Vercel URL in production, http://localhost:3001
 * locally. Unset, /docs is not routed.
 */
export const VARIS_DOCS_ORIGIN = process.env.VARIS_DOCS_ORIGIN;

/** Fixed credit rate: 500 credits is $0.05, so one credit is $0.0001. */
export const CREDITS_PER_USD = 10_000;

/** A top-up is $10 to $2,000, in whole cents. $10 keeps Stripe's fee inside our take. */
export const TOP_UP_MIN_CENTS = 1_000;
export const TOP_UP_MAX_CENTS = 200_000;

/** The amounts offered as one-tap buttons, in cents. */
export const TOP_UP_PRESET_CENTS = [2_500, 5_000, 10_000, 50_000, 100_000] as const;

/**
 * Below this, the dashboard warns that a balance is running out. $10, which is
 * a few hundred calls at typical prices — enough warning to top up before an
 * agent starts failing mid-task.
 */
export const LOW_BALANCE_CREDITS = 30_000;

/** Window for the "last 7 days" metrics on the dashboard home. */
export const ACTIVITY_WINDOW_DAYS = 7;
