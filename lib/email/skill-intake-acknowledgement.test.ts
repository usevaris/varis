import { describe, expect, it } from "vitest";
import {
  SKILL_INTAKE_EMAIL,
  skillIntakeAcknowledgement,
} from "./skill-intake-acknowledgement";

const INTAKE = {
  name: "Ada",
  email: "ada@example.test",
  repoUrl: "https://github.com/ada/skills",
};

describe("skillIntakeAcknowledgement", () => {
  it("names the address it was sent to, in both parts", () => {
    const { html, text } = skillIntakeAcknowledgement(INTAKE);
    expect(html).toContain("ada@example.test filled in the intake form");
    expect(text).toContain("ada@example.test filled in the intake form");
  });

  it("greets the creator, links their repository, and signs off, in both parts", () => {
    const { html, text } = skillIntakeAcknowledgement(INTAKE);
    for (const part of [html, text]) {
      expect(part).toContain("Thanks, Ada.");
      expect(part).toContain("Guxtin, creator of Varis");
      expect(part).toContain("https://github.com/ada/skills");
    }
    expect(html).toContain('href="https://github.com/ada/skills"');
  });

  it("escapes everything the creator wrote in the HTML", () => {
    const { html } = skillIntakeAcknowledgement({
      ...INTAKE,
      name: "<script>x</script>",
      email: 'a"<b>@x.io',
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("a&quot;&lt;b&gt;@x.io");
  });

  it("uses the subject from the copy", () => {
    expect(skillIntakeAcknowledgement(INTAKE).subject).toBe(SKILL_INTAKE_EMAIL.subject);
  });
});
