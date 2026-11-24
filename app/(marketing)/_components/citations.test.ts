import { describe, expect, it } from "vitest";
import { displayUrl } from "./citations";

describe("displayUrl", () => {
  it.each([
    ["https://cognition.com/blog/frontier-code-1.1", "cognition.com/blog/frontier-code-1.1"],
    ["https://joost.blog/self-updating-agent-skills/", "joost.blog/self-updating-agent-skills"],
    ["http://www.example.com/", "example.com"],
    ["https://doi.org/10.1037/0033-295X.100.3.363", "doi.org/10.1037/0033-295X.100.3.363"],
  ])("writes %s as %s", (url, shown) => {
    expect(displayUrl(url)).toBe(shown);
  });
});
