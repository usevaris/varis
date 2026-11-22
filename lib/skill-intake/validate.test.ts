import { describe, expect, it } from "vitest";
import {
  normaliseGitHubRepoUrl,
  SKILL_INTAKE_ERRORS,
  validateSkillIntake,
} from "./validate";

const VALID = {
  name: "  Ada Lovelace ",
  email: " Ada@Example.test ",
  charge_intent: "maybe",
  repo_url: "https://github.com/ada/analytical-skills",
};

describe("normaliseGitHubRepoUrl", () => {
  it.each([
    ["https://github.com/ada/skills", "https://github.com/ada/skills"],
    ["github.com/ada/skills", "https://github.com/ada/skills"],
    ["http://www.github.com/ada/skills/", "https://github.com/ada/skills"],
    ["https://GitHub.com/Ada/Skills.git", "https://github.com/Ada/Skills"],
    ["https://github.com/ada/skills?tab=readme#top", "https://github.com/ada/skills"],
    ["https://github.com/ada/skills/tree/main/pdf", "https://github.com/ada/skills"],
    ["https://github.com/old--name/my_repo.v2", "https://github.com/old--name/my_repo.v2"],
  ])("accepts %s", (input, expected) => {
    expect(normaliseGitHubRepoUrl(input)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "not a url",
    "https://gitlab.com/ada/skills",
    "https://github.com.evil.test/ada/skills",
    "https://gist.github.com/ada/abc123",
    "https://github.com/ada",
    "https://github.com/",
    "https://github.com/-ada/skills",
    "https://github.com/ada/..",
    "https://github.com/orgs/usevaris",
    "https://github.com/settings/profile",
    "ftp://github.com/ada/skills",
    "https://user:pass@github.com/ada/skills",
    "https://github.com:8443/ada/skills",
    `https://github.com/${"a".repeat(40)}/skills`,
    `https://github.com/ada/${"r".repeat(101)}`,
  ])("refuses %s", (input) => {
    expect(normaliseGitHubRepoUrl(input)).toBeNull();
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
        repoUrl: "https://github.com/ada/analytical-skills",
      },
    });
  });

  it("reports every bad field at once", () => {
    expect(
      validateSkillIntake({ name: " ", email: "nope", charge_intent: "sure", repo_url: "x" }),
    ).toEqual({
      ok: false,
      errors: {
        name: SKILL_INTAKE_ERRORS.name,
        email: SKILL_INTAKE_ERRORS.email,
        charge_intent: SKILL_INTAKE_ERRORS.chargeIntent,
        repo_url: SKILL_INTAKE_ERRORS.repoUrl,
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
      ["charge_intent", "email", "name", "repo_url"],
    );
  });

  it("ignores fields that aren't strings", () => {
    const result = validateSkillIntake({ ...VALID, name: ["Ada"] });
    expect(result).toEqual({ ok: false, errors: { name: SKILL_INTAKE_ERRORS.name } });
  });
});
