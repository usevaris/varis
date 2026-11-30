// Error reporting. The only module that calls Sentry, apart from the init
// files and instrumentation.ts, the same way Stripe sits behind
// lib/payments/adapter.ts.
//
// Report only errors that mean Varis itself is wrong: a ledger RPC that
// failed, a Stripe call that threw, a cron run that died. Never an expected
// outcome. A provider failing, a rejected credential, a spend limit, or bad
// input already lands in invocations or a 4xx, and would burn the free
// plan's 5,000 errors a month.
//
// Don't report an error that is rethrown: onRequestError in
// instrumentation.ts sees it already.
//
// Runs in the browser too (app/global-error.tsx), so no server-only imports.

import * as Sentry from "@sentry/nextjs";
import { CREDENTIAL_PREFIXES } from "@/lib/constants";

/**
 * IDs only. Never an email, a name, a request body, or a provider response:
 * a value that doesn't look like the ID it claims to be is dropped.
 */
export type ErrorContext = {
  /** A fixed label for the call site, such as "gateway.settle_invocation". */
  where: string;
  ownerId?: string | null;
  agentId?: string | null;
  serviceId?: string | null;
  invocationId?: string | null;
  userId?: string | null;
  requestId?: string | null;
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const entityId = (kind: string) => new RegExp(`^var_${kind}_[0-9A-Za-z]{14}$`);

/** Each tag, and the shape its value must have to be sent. */
const ID_TAGS = {
  ownerId: ["owner_id", entityId("ownr")],
  agentId: ["agent_id", entityId("agnt")],
  serviceId: ["service_id", entityId("srvc")],
  invocationId: ["invocation_id", entityId("invk")],
  userId: ["user_id", new RegExp(`^${UUID}$`, "i")],
  requestId: ["request_id", new RegExp(`^var_req_${UUID}$`, "i")],
} as const satisfies Record<
  Exclude<keyof ErrorContext, "where">,
  readonly [string, RegExp]
>;

const WHERE = /^[a-z0-9_.:-]{1,64}$/;

/** Read on each call, so tests can unset it. Inlined into the browser bundle. */
function errorReportingEnabled(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN);
}

/**
 * Sends an error to Sentry with ID tags. Does nothing when
 * NEXT_PUBLIC_SENTRY_DSN is unset, as in local development and tests. Never
 * throws.
 */
export function reportError(error: unknown, context: ErrorContext): void {
  if (!errorReportingEnabled()) return;
  try {
    const tags = errorTags(context);
    Sentry.captureException(asError(error), {
      tags,
      // One issue per call site. A database error that isn't an Error has
      // no stack of its own, so the default grouping alone would merge them.
      fingerprint: ["{{ default }}", tags.where ?? "unlabelled"],
    });
  } catch {
    // Reporting must never break the request it reports on.
  }
}

/** The context as Sentry tags, keeping only values shaped like their ID. */
export function errorTags(context: ErrorContext): Record<string, string> {
  const tags: Record<string, string> = {};
  if (typeof context.where === "string" && WHERE.test(context.where)) {
    tags.where = context.where;
  }
  for (const [key, [tag, shape]] of Object.entries(ID_TAGS)) {
    const value = context[key as keyof typeof ID_TAGS];
    if (typeof value === "string" && shape.test(value)) tags[tag] = value;
  }
  return tags;
}

/**
 * Supabase returns errors as values, and not every one is an Error. Keeps
 * the message and code only: details and hint can quote row values.
 */
function asError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (typeof error === "object" && error !== null && "message" in error) {
    const { message, code } = error as { message: unknown; code?: unknown };
    const wrapped = new Error(String(message));
    wrapped.name = typeof code === "string" && code ? `DatabaseError ${code}` : "DatabaseError";
    return wrapped;
  }
  return new Error(typeof error === "string" ? error : "Non-error value reported");
}

// --- Scrubbing ----------------------------------------------------------------

const TOKEN_PATTERN = new RegExp(
  `(${CREDENTIAL_PREFIXES.join("|")})[A-Za-z0-9_-]+`,
  "g",
);

/**
 * The only request headers sent, matched without regard to case. An
 * allowlist, so Authorization, Cookie, and the forwarded-IP and geo headers
 * Vercel adds never leave.
 */
const KEPT_HEADERS = new Set([
  "accept",
  "content-type",
  "host",
  "user-agent",
  "x-varis-owner-identifier",
  "x-vercel-id",
]);

/** Replaces every Varis token in a string with its prefix and [redacted]. */
export function redactTokens(value: string): string {
  return value.replace(TOKEN_PATTERN, "$1[redacted]");
}

/**
 * Removes credentials and bodies from an event before it leaves the process:
 * every header not in KEPT_HEADERS, the request body and cookies, and any
 * Varis token anywhere in the event, from messages and exception values to
 * breadcrumbs and extra data. Mutates and returns the event.
 *
 * dataCollection in errorReportingOptions already stops most of this at the
 * source. This is the backstop that doesn't depend on SDK defaults.
 */
export function scrubEvent<T extends Sentry.Event>(event: T): T {
  const request = event.request;
  if (request) {
    delete request.data;
    delete request.cookies;
    if (request.headers) {
      for (const name of Object.keys(request.headers)) {
        if (!KEPT_HEADERS.has(name.toLowerCase())) delete request.headers[name];
      }
    }
  }
  redactInPlace(event, new WeakSet());
  return event;
}

/**
 * Breadcrumbs from console calls and outgoing requests are dropped. The
 * gateway's log lines carry provider response bodies and its requests carry
 * GET inputs in the query, and neither may reach Sentry.
 */
const DROPPED_BREADCRUMBS = new Set(["console", "fetch", "xhr", "http"]);

export function dropSensitiveBreadcrumb(
  breadcrumb: Sentry.Breadcrumb,
): Sentry.Breadcrumb | null {
  return breadcrumb.category && DROPPED_BREADCRUMBS.has(breadcrumb.category)
    ? null
    : breadcrumb;
}

function redactInPlace(node: object, seen: WeakSet<object>): void {
  if (seen.has(node)) return;
  seen.add(node);
  const record = node as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const value = record[key];
    if (typeof value === "string") {
      record[key] = redactTokens(value);
    } else if (typeof value === "object" && value !== null) {
      redactInPlace(value, seen);
    }
  }
}

// --- Init options ---------------------------------------------------------------

/**
 * The options every Sentry.init shares: instrumentation-client.ts and
 * sentry.server.config.ts. Errors only: no tracing, no Replay.
 */
export function errorReportingOptions() {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  return {
    dsn,
    enabled: Boolean(dsn),
    environment:
      process.env.VERCEL_ENV ?? process.env.NEXT_PUBLIC_VERCEL_ENV ?? "development",
    // v11 replaced sendDefaultPii with dataCollection, and an unset
    // dataCollection collects everything. Request headers stay, for
    // debugging; scrubEvent keeps only those in KEPT_HEADERS.
    dataCollection: {
      userInfo: false,
      cookies: false,
      // The default collects every direction, provider responses included.
      httpBodies: [],
      stackFrameVariables: false,
      databaseQueryData: false,
    },
    tracesSampleRate: 0,
    // tracesSampleRate 0 still counts as tracing enabled to the SDK, which
    // would add sentry-trace and baggage headers to outgoing requests,
    // including the gateway's calls to providers. An empty list sends none.
    tracePropagationTargets: [],
    // Browser notices, not failures: the browser delivers the remaining
    // resize notifications on the next frame. Older Chrome words it the
    // first way.
    ignoreErrors: [
      "ResizeObserver loop limit exceeded",
      "ResizeObserver loop completed with undelivered notifications",
    ],
    beforeBreadcrumb: dropSensitiveBreadcrumb,
    // No beforeSendTransaction: v11 sends no transaction events.
    beforeSend: scrubEvent,
  } satisfies Parameters<typeof Sentry.init>[0];
}
