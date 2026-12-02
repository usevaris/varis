import { describe, expect, it } from "vitest";
import { fillTemplate } from "./fill-template";

describe("fillTemplate", () => {
  it("replaces every placeholder, as often as it appears", () => {
    expect(fillTemplate("{{a}} and {{b}}, then {{a}}", { a: "x", b: 2 })).toBe("x and 2, then x");
  });

  it("throws on a placeholder it has no value for", () => {
    expect(() => fillTemplate("Hello {{name}}", {})).toThrow("no value for {{name}}");
  });
});
