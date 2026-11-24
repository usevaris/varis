// The intake form's side of POST /api/skill-intakes: checks the fields with
// the same rules the route uses, sends them, and turns the answer into what
// the form shows. Kept out of the component so it can be tested without a
// browser.

import {
  type SkillIntakeField,
  validateSkillIntake,
} from "@/lib/skill-intake/validate";

export const SKILL_INTAKE_PATH = "/api/skill-intakes";

export type SkillIntakeFormValues = {
  name: string;
  email: string;
  charge_intent: string;
  github_url: string;
  /** The honeypot. People never see it, so it stays empty. */
  website: string;
};

export type SkillIntakeFormResult =
  | { ok: true }
  | {
      ok: false;
      fieldErrors: Partial<Record<SkillIntakeField, string>>;
      /** An error that belongs to the whole form, not one field. */
      formError?: string;
    };

export const SKILL_INTAKE_FORM_ERRORS = {
  rateLimited: "Too many attempts from here. Wait a few minutes and try again.",
  server: "We couldn't save your details. Try again.",
  offline: "We couldn't reach Varis. Check your connection and try again.",
} as const;

const FIELDS = new Set<string>(["name", "email", "charge_intent", "github_url"]);

/**
 * Validates and submits the form. Never throws. Fields are checked before
 * anything is sent, so a typo costs no round trip, and the route checks them
 * again.
 */
export async function submitSkillIntakeForm(
  values: SkillIntakeFormValues,
  fetchImpl: typeof fetch = fetch,
): Promise<SkillIntakeFormResult> {
  // A bot that filled the honeypot gets the route's quiet success, so it
  // goes to the server like any other submission.
  if (!values.website) {
    const validation = validateSkillIntake(values);
    if (!validation.ok) return { ok: false, fieldErrors: validation.errors };
  }

  let response: Response;
  try {
    response = await fetchImpl(SKILL_INTAKE_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
  } catch {
    return { ok: false, fieldErrors: {}, formError: SKILL_INTAKE_FORM_ERRORS.offline };
  }

  if (response.ok) return { ok: true };
  if (response.status === 429) {
    return { ok: false, fieldErrors: {}, formError: SKILL_INTAKE_FORM_ERRORS.rateLimited };
  }
  if (response.status === 400) {
    const fieldErrors = await fieldErrorsFrom(response);
    if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  }
  return { ok: false, fieldErrors: {}, formError: SKILL_INTAKE_FORM_ERRORS.server };
}

/** The route's error details, `{ path: "/email", message }`, by field. */
async function fieldErrorsFrom(
  response: Response,
): Promise<Partial<Record<SkillIntakeField, string>>> {
  const errors: Partial<Record<SkillIntakeField, string>> = {};
  try {
    const body = (await response.json()) as {
      error?: { details?: { path?: unknown; message?: unknown }[] };
    };
    for (const detail of body.error?.details ?? []) {
      const field = typeof detail.path === "string" ? detail.path.replace(/^\//, "") : "";
      if (FIELDS.has(field) && typeof detail.message === "string") {
        errors[field as SkillIntakeField] = detail.message;
      }
    }
  } catch {
    // Not the envelope; the caller falls back to the general error.
  }
  return errors;
}
