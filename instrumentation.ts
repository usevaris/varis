// Server start-up and server errors. register() loads Sentry once per server
// instance; onRequestError reports anything a route handler, server action,
// or server component throws and doesn't catch.

import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
}

export const onRequestError = Sentry.captureRequestError;
