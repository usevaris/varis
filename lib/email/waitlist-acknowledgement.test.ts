import { describe, expect, it } from "vitest";
import { waitlistAcknowledgement } from "./waitlist-acknowledgement";

describe("waitlistAcknowledgement", () => {
  it("names the address it was sent to, in both parts", () => {
    const { html, text } = waitlistAcknowledgement("ada@example.test");
    expect(html).toContain("ada@example.test joined the waitlist");
    expect(text).toContain("ada@example.test joined the waitlist");
  });

  it("escapes the address in the HTML", () => {
    const { html } = waitlistAcknowledgement('a"<b>@x.io');
    expect(html).not.toContain("<b>");
    expect(html).toContain("a&quot;&lt;b&gt;@x.io");
  });

  it("carries the homepage's headline and sections", () => {
    const { html, text } = waitlistAcknowledgement("ada@example.test");
    for (const part of [html, text]) {
      expect(part).toContain("Your next customer isn");
      expect(part).toContain("If an agent would pay for it, list it.");
      expect(part).toContain("varis publish");
    }
  });
});
