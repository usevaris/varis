// The intake form's rules, shared by the form (to show errors before a round
// trip) and POST /api/skill-intakes (which trusts nothing the browser sends).
// public.submit_skill_intake checks the same rules again in the database.

import { Validator } from "@/lib/validation";

export const CHARGE_INTENTS = ["yes", "maybe", "no"] as const;

export type ChargeIntent = (typeof CHARGE_INTENTS)[number];

/** The form's field names, as the request body and the error details use them. */
export type SkillIntakeField = "name" | "email" | "charge_intent" | "github_url";

export type SkillIntake = {
  name: string;
  email: string;
  chargeIntent: ChargeIntent;
  /** Always https://github.com/<owner>: a profile, not a repository. */
  githubUrl: string;
};

export type SkillIntakeValidation =
  | { ok: true; intake: SkillIntake }
  | { ok: false; errors: Partial<Record<SkillIntakeField, string>> };

export const SKILL_INTAKE_ERRORS = {
  name: "Enter your name.",
  nameLength: "Use 100 characters or fewer.",
  email: "Enter a valid email address.",
  chargeIntent: "Choose an answer.",
  githubUrl: "Enter your GitHub profile, like https://github.com/you.",
} as const;

const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;

/**
 * GitHub's own top-level pages, which look like /<owner> but aren't
 * profiles: github.com/orgs/varis, github.com/settings/profile.
 */
const RESERVED_OWNERS = new Set([
  "about", "apps", "collections", "enterprise", "explore", "features",
  "login", "marketplace", "notifications", "orgs", "pricing", "settings",
  "sponsors", "topics", "users",
]);

const OWNER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;

/**
 * The GitHub profile a submission points at, as https://github.com/<owner>,
 * or null when it doesn't point at one. A profile rather than a repository,
 * so a creator with skills in several repositories doesn't have to pick one.
 *
 * Forgiving about what people paste: a bare handle (ada, @ada), no scheme,
 * http, www, a trailing slash, a query or fragment, or a link to one of their
 * repositories or anything deeper, which is cut back to its owner.
 */
export function normaliseGitHubProfileUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const handle = trimmed.replace(/^@/, "");
  if (OWNER_PATTERN.test(handle)) return profileUrl(handle);

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") return null;

  const [owner] = url.pathname.split("/").filter(Boolean);
  if (!owner || !OWNER_PATTERN.test(owner)) return null;
  return profileUrl(owner);
}

function profileUrl(owner: string): string | null {
  return RESERVED_OWNERS.has(owner.toLowerCase()) ? null : `https://github.com/${owner}`;
}

/**
 * Checks an intake submission, field by field, and returns it cleaned: the
 * name trimmed, the email trimmed and lowercased, and the GitHub profile
 * normalised. Takes `unknown` because the route passes the parsed body as is.
 */
export function validateSkillIntake(input: unknown): SkillIntakeValidation {
  const body = typeof input === "object" && input !== null
    ? (input as Record<string, unknown>)
    : {};
  const text = (key: SkillIntakeField) =>
    typeof body[key] === "string" ? (body[key] as string) : "";

  const name = text("name").trim();
  const email = text("email").trim().toLowerCase();
  const chargeIntent = text("charge_intent");
  const githubUrl = normaliseGitHubProfileUrl(text("github_url"));

  const errors: Partial<Record<SkillIntakeField, string>> = {};

  const nameError = new Validator()
    .required(SKILL_INTAKE_ERRORS.name)
    .maxLength(MAX_NAME_LENGTH, SKILL_INTAKE_ERRORS.nameLength)
    .validate(name);
  if (nameError) errors.name = nameError;

  const emailError = new Validator()
    .required(SKILL_INTAKE_ERRORS.email)
    .email(SKILL_INTAKE_ERRORS.email)
    .maxLength(MAX_EMAIL_LENGTH, SKILL_INTAKE_ERRORS.email)
    .validate(email);
  if (emailError) errors.email = emailError;

  if (!isChargeIntent(chargeIntent)) {
    errors.charge_intent = SKILL_INTAKE_ERRORS.chargeIntent;
  }

  if (!githubUrl) errors.github_url = SKILL_INTAKE_ERRORS.githubUrl;

  if (Object.keys(errors).length > 0 || !githubUrl || !isChargeIntent(chargeIntent)) {
    return { ok: false, errors };
  }
  return { ok: true, intake: { name, email, chargeIntent, githubUrl } };
}

function isChargeIntent(value: string): value is ChargeIntent {
  return (CHARGE_INTENTS as readonly string[]).includes(value);
}
