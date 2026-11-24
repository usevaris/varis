import { describe, expect, it, vi } from "vitest";
import {
  SKILL_INTAKE_FORM_ERRORS,
  SKILL_INTAKE_PATH,
  submitSkillIntakeForm,
  type SkillIntakeFormValues,
} from "./submit-form";
import { SKILL_INTAKE_ERRORS } from "./validate";

const VALUES: SkillIntakeFormValues = {
  name: "Ada",
  email: "ada@example.test",
  charge_intent: "yes",
  github_url: "https://github.com/ada",
  website: "",
};

function respond(status: number, body: unknown = {}) {
  return vi.fn(async () => Response.json(body, { status }));
}

describe("submitSkillIntakeForm", () => {
  it("posts the values as JSON and reports success", async () => {
    const fetchImpl = respond(200);
    expect(await submitSkillIntakeForm(VALUES, fetchImpl)).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledWith(SKILL_INTAKE_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(VALUES),
    });
  });

  it("stops bad fields before sending anything", async () => {
    const fetchImpl = respond(200);
    const result = await submitSkillIntakeForm({ ...VALUES, github_url: "gitlab.com/a/b" }, fetchImpl);
    expect(result).toEqual({ ok: false, fieldErrors: { github_url: SKILL_INTAKE_ERRORS.githubUrl } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends a filled honeypot without checking, for the route's quiet success", async () => {
    const fetchImpl = respond(200);
    const result = await submitSkillIntakeForm({ ...VALUES, name: "", website: "x" }, fetchImpl);
    expect(result).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("maps the route's field details to fields", async () => {
    const fetchImpl = respond(400, {
      error: {
        code: "invalid_request",
        details: [
          { path: "/email", message: "Enter a valid email address." },
          { path: "/unknown", message: "ignored" },
        ],
      },
    });
    expect(await submitSkillIntakeForm(VALUES, fetchImpl)).toEqual({
      ok: false,
      fieldErrors: { email: "Enter a valid email address." },
    });
  });

  it("explains a rate limit", async () => {
    expect(await submitSkillIntakeForm(VALUES, respond(429))).toEqual({
      ok: false,
      fieldErrors: {},
      formError: SKILL_INTAKE_FORM_ERRORS.rateLimited,
    });
  });

  it.each([500, 400])("falls back to the general error on a %i without details", async (status) => {
    expect(await submitSkillIntakeForm(VALUES, respond(status, { error: {} }))).toEqual({
      ok: false,
      fieldErrors: {},
      formError: SKILL_INTAKE_FORM_ERRORS.server,
    });
  });

  it("says so when the request never arrives", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await submitSkillIntakeForm(VALUES, fetchImpl)).toEqual({
      ok: false,
      fieldErrors: {},
      formError: SKILL_INTAKE_FORM_ERRORS.offline,
    });
  });
});
