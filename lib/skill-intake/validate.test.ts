import { describe, expect, it } from "vitest";
import {
  normaliseGitHubProfileUrl,
  SKILL_INTAKE_ERRORS,
  validateSkillIntake,
} from "./validate";

const VALID = {
  name: "  Ada Lovelace ",
  email: " Ada@Example.test ",
  charge_intent: "maybe",
  github_url: "https://github.com/ada/analytical-skills",
};
// The repository link above is cut back to the profile.

describe("normaliseGitHubProfileUrl", () => {
  it.each([
    ["https://github.com/ada", "https://github.com/ada"],
    ["github.com/ada", "https://github.com/ada"],
    ["http://www.github.com/ada/", "https://github.com/ada"],
    ["https://GitHub.com/Ada", "https://github.com/Ada"],
    ["https://github.com/ada?tab=repositories#top", "https://github.com/ada"],
    // A repository, or anything inside one, is cut back to its owner.
    ["https://github.com/ada/skills", "https://github.com/ada"],
    ["https://github.com/ada/skills/tree/main/pdf", "https://github.com/ada"],
    // A bare handle, with or without the @.
    ["ada", "https://github.com/ada"],
    ["@old--name", "https://github.com/old--name"],
    [" Ada-L ", "https://github.com/Ada-L"],
  ])("accepts %s", (input, expected) => {
    expect(normaliseGitHubProfileUrl(input)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "@",
    "not a url",
    "ada.dev",
    "https://gitlab.com/ada",
    "https://github.com.evil.test/ada",
    "https://gist.github.com/ada/abc123",
    "https://github.com/",
    "https://github.com/-ada",
    "-ada",
    "https://github.com/orgs/usevaris",
    "https://github.com/settings/profile",
    "settings",
    "ftp://github.com/ada",
    "https://user:pass@github.com/ada",
    "https://github.com:8443/ada",
    `https://github.com/${"a".repeat(40)}`,
    "a".repeat(40),
  ])("refuses %s", (input) => {
    expect(normaliseGitHubProfileUrl(input)).toBeNull();
  });
});

describe("validateSkillIntake", () => {
  it("returns the intake cleaned", () => {
    expect(validateSkillIntake(VALID)).toEqual({
      ok: true,
      intake: {
        name: "Ada Lovelace",
        email: "ada@example.test",
        chargeIntent: "maybe",
        githubUrl: "https://github.com/ada",
      },
    });
  });

  it("reports every bad field at once", () => {
    expect(
      validateSkillIntake({ name: " ", email: "nope", charge_intent: "sure", github_url: "gitlab.com/x" }),
    ).toEqual({
      ok: false,
      errors: {
        name: SKILL_INTAKE_ERRORS.name,
        email: SKILL_INTAKE_ERRORS.email,
        charge_intent: SKILL_INTAKE_ERRORS.chargeIntent,
        github_url: SKILL_INTAKE_ERRORS.githubUrl,
      },
    });
  });

  it("refuses a name over 100 characters", () => {
    const result = validateSkillIntake({ ...VALID, name: "n".repeat(101) });
    expect(result).toEqual({ ok: false, errors: { name: SKILL_INTAKE_ERRORS.nameLength } });
  });

  it("refuses an email over 254 characters", () => {
    const result = validateSkillIntake({ ...VALID, email: `${"a".repeat(250)}@x.io` });
    expect(result).toEqual({ ok: false, errors: { email: SKILL_INTAKE_ERRORS.email } });
  });

  it.each([null, "a string", 42, []])("treats a %p body as empty", (body) => {
    const result = validateSkillIntake(body);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(
      ["charge_intent", "email", "github_url", "name"],
    );
  });

  it("ignores fields that aren't strings", () => {
    const result = validateSkillIntake({ ...VALID, name: ["Ada"] });
    expect(result).toEqual({ ok: false, errors: { name: SKILL_INTAKE_ERRORS.name } });
  });
});
