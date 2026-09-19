/**
 * Public hostname of the Varis API. Reference this, never the literal string.
 */
export const VARIS_API_HOST = "api.varis.mx";

export const VARIS_API_BASE_URL = `https://${VARIS_API_HOST}`;

/** Fixed credit rate: 500 credits is $0.05, so one credit is $0.0001. */
export const CREDITS_PER_USD = 10_000;
