/**
 * Public hostname of the Varis API. Reference this, never the literal string.
 */
export const VARIS_API_HOST = "api.varis.mx";

export const VARIS_API_BASE_URL = `https://${VARIS_API_HOST}`;

/** Fixed credit rate: 500 credits is $0.05, so one credit is $0.0001. */
export const CREDITS_PER_USD = 10_000;

/**
 * Below this, the dashboard warns that a balance is running out. $10, which is
 * a few hundred calls at typical prices — enough warning to top up before an
 * agent starts failing mid-task.
 */
export const LOW_BALANCE_CREDITS = 100_000;

/** Window for the "last 7 days" metrics on the dashboard home. */
export const ACTIVITY_WINDOW_DAYS = 7;
