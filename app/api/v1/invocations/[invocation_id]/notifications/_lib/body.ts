// The four notification bodies, discriminated on `status`. The SDK builds
// them; a provider reporting by hand writes the same JSON.

import { z } from "zod";
import type { ErrorDetail } from "@/lib/api/response";

/** A provider's message to agents is cut to this many characters. */
const MAX_MESSAGE_CHARS = 160;

/** Every call ends within 24 hours, so a longer ETA can't be true. */
const MAX_ETA_SECONDS = 86_400;

const message = z
  .string()
  .optional()
  .transform((text) => (text ? text.slice(0, MAX_MESSAGE_CHARS) : null));

const etaSeconds = z.number().int().min(0).max(MAX_ETA_SECONDS).optional();

const notificationBody = z.discriminatedUnion("status", [
  z.object({ status: z.literal("started"), eta_seconds: etaSeconds, message }),
  z.object({
    status: z.literal("running"),
    progress_percent: z.number().int().min(0).max(100).optional(),
    eta_seconds: etaSeconds,
    message,
  }),
  z.object({ status: z.literal("completed"), result: z.unknown() }),
  z.object({
    status: z.literal("failed"),
    message,
    // Set by the SDK when it measured a result too large to send (D35).
    reason: z.literal("output_too_large").optional(),
  }),
]);

export type NotificationBody = z.infer<typeof notificationBody>;

/** The parsed body, or the problems with it, in the API's detail shape. */
export function parseNotificationBody(
  raw: unknown,
): { ok: true; body: NotificationBody } | { ok: false; details: ErrorDetail[] } {
  const parsed = notificationBody.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      details: parsed.error.issues.map((issue) => ({
        path: `/${issue.path.join("/")}`,
        message: issue.message,
      })),
    };
  }
  // `result` may be any JSON, null included, but it must be there.
  if (
    parsed.data.status === "completed" &&
    !Object.hasOwn(raw as object, "result")
  ) {
    return {
      ok: false,
      details: [{ path: "/result", message: "result is required" }],
    };
  }
  return { ok: true, body: parsed.data };
}

/** An ETA in seconds as the timestamp the database stores, or null. */
export function etaToTimestamp(seconds: number | undefined): string | null {
  return seconds === undefined
    ? null
    : new Date(Date.now() + seconds * 1000).toISOString();
}
