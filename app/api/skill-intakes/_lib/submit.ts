// app/api/skill-intakes/_lib/submit.ts
//
// POST /api/skill-intakes
//
// The intake form on the website. Records a creator in private.skill_intakes
// and, the first time an email is seen, sends one acknowledgement.
//
// Not part of the public API: it lives outside /v1, so it isn't in
// openapi.yaml and api.usevaris.com doesn't serve it. It answers with the
// same envelope as /v1 (lib/api/response.ts) so the form reads errors the
// same way.
//
// HOW A SUBMISSION FLOWS
//   1. Count it against the caller's IP ("skillIntake" in lib/rate-limit.ts).
//   2. A filled honeypot (`website`) gets the success response and nothing
//      else, so a bot learns nothing.
//   3. Validate with lib/skill-intake/validate.ts. Bad fields answer 400 with
//      a detail per field.
//   4. public.submit_skill_intake inserts, or updates the row with that email.
//   5. Only on 'created', and within the global "skillIntakeAcknowledgement"
//      cap, send the acknowledgement. A failed or skipped send never fails
//      the submission: the creator is recorded either way.

import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import { hitRateLimit, ipSubject, rateLimitedResponse } from "@/lib/rate-limit";
import { utmCookieValue, utmFromCookie } from "@/lib/attribution";
import { queueEmail } from "@/lib/email/queue";
import {
  SKILL_INTAKE_FROM,
  skillIntakeAcknowledgement,
} from "@/lib/email/skill-intake-acknowledgement";
import {
  SKILL_INTAKE_ERRORS,
  type SkillIntake,
  type SkillIntakeField,
  validateSkillIntake,
} from "@/lib/skill-intake/validate";

type Outcome = "created" | "updated";

/** The hidden field people never see. The form leaves it empty. */
export const HONEYPOT_FIELD = "website";

const FIELD_ERRORS: Record<SkillIntakeField, string> = {
  name: SKILL_INTAKE_ERRORS.name,
  email: SKILL_INTAKE_ERRORS.email,
  charge_intent: SKILL_INTAKE_ERRORS.chargeIntent,
  github_url: SKILL_INTAKE_ERRORS.githubUrl,
};

export async function POST(request: Request) {
  const requestId = newRequestId();

  const limit = await hitRateLimit("skillIntake", ipSubject(request.headers));
  if (!limit.allowed) {
    return rateLimitedResponse(requestId, limit.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "invalid_request", "The body is not valid JSON.", requestId);
  }

  if (isHoneypotFilled(body)) return apiSuccess({}, requestId);

  const validation = validateSkillIntake(body);
  if (!validation.ok) {
    return invalidFields(requestId, validation.errors);
  }

  const outcome = await recordSkillIntake(validation.intake, request.headers, requestId);
  if (outcome instanceof Response) return outcome;

  if (outcome === "created") {
    await acknowledgeSkillIntake(validation.intake, requestId);
  }
  return apiSuccess({}, requestId);
}

function isHoneypotFilled(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return false;
  const value = (body as Record<string, unknown>)[HONEYPOT_FIELD];
  return typeof value === "string" ? value.trim().length > 0 : value != null;
}

function invalidFields(
  requestId: string,
  errors: Partial<Record<SkillIntakeField, string>>,
): Response {
  return apiError(400, "invalid_request", "Some fields need fixing.", requestId, {
    details: Object.entries(errors).map(([field, message]) => ({
      path: `/${field}`,
      message: message as string,
    })),
  });
}

/** Writes the intake, or returns the error response to send instead. */
async function recordSkillIntake(
  intake: SkillIntake,
  headers: Headers,
  requestId: string,
): Promise<Outcome | Response> {
  const utm = utmFromCookie(utmCookieValue(headers.get("cookie") ?? ""));

  const { data, error } = await adminClient().rpc("submit_skill_intake", {
    arg_email: intake.email,
    arg_name: intake.name,
    arg_charge_intent: intake.chargeIntent,
    arg_github_url: intake.githubUrl,
    arg_utm_source: utm.utm_source ?? null,
    arg_utm_medium: utm.utm_medium ?? null,
    arg_utm_campaign: utm.utm_campaign ?? null,
  });

  if (error) {
    // 22023 names the field the database refused, if its rules have drifted
    // from validate.ts.
    if (error.code === "22023" && error.message in FIELD_ERRORS) {
      const field = error.message as SkillIntakeField;
      return invalidFields(requestId, { [field]: FIELD_ERRORS[field] });
    }
    console.error("[skill-intake] submit failed", { requestId, error });
    reportError(error, { where: "skill_intake.submit", requestId });
    return apiError(500, "internal_error", "We couldn't save your details. Try again.", requestId);
  }

  return data as Outcome;
}

async function acknowledgeSkillIntake(intake: SkillIntake, requestId: string): Promise<void> {
  const cap = await hitRateLimit("skillIntakeAcknowledgement", "all");
  if (!cap.allowed) {
    console.warn("[skill-intake] hourly acknowledgement cap reached", { requestId });
    return;
  }

  const message = skillIntakeAcknowledgement(intake);
  // Queued like every email; it goes out as soon as this request ends, and
  // the minute cron retries it if Resend refuses (lib/email/queue.ts).
  const queued = await queueEmail({
    from: SKILL_INTAKE_FROM,
    to: intake.email,
    subject: message.subject,
    html: message.html,
    text: message.text,
    // One acknowledgement per address, even if this request is retried.
    idempotencyKey: `skill-intake-ack:${intake.email}`,
  });

  if (!queued.ok) {
    console.error("[skill-intake] acknowledgement not queued", { requestId });
    reportError(new Error("Skill intake acknowledgement not sent"), {
      where: "skill_intake.acknowledgement",
      requestId,
    });
  }
}
