import { describe, expect, it } from "vitest";
import { withoutPrompts } from "./code-tabs";

describe("withoutPrompts", () => {
  it("copies a command without its prompt", () => {
    expect(withoutPrompts("$ brew install usevaris/tap/varis"))
      .toBe("brew install usevaris/tap/varis");
  });

  it("leaves code with no prompt untouched", () => {
    const code = '// npm install @usevaris/sdk\nimport { Varis } from "@usevaris/sdk";';
    expect(withoutPrompts(code)).toBe(code);
  });

  it("strips only a leading prompt on each line", () => {
    expect(withoutPrompts("$ echo $ HOME\n  $ not a prompt"))
      .toBe("echo $ HOME\n  $ not a prompt");
  });
});
