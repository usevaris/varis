import { describe, expect, it } from "vitest";
import { priceChangeWords, skillPriceChangeEmail } from "./skill-price-change";

const NOTICE = {
  to: "grace@example.test",
  skillId: "var_skll_notes000000001",
  handle: "ada/notes",
  workspaceName: "Grace's workspace",
  agentNames: ["Laptop", "Script", "Server"],
  fromChargeCredits: 51_250,
  toChargeCredits: 61_500,
  changedAt: new Date("2026-12-03T10:00:00Z"),
  idempotencyKey: "skill-price-x",
};

describe("priceChangeWords", () => {
  it("quotes both charges, the day updates follow, and every agent", () => {
    const { title, paragraphs } = priceChangeWords(NOTICE);
    expect(title).toBe("ada/notes has a new price");
    expect(paragraphs[0]).toBe(
      "The creator of ada/notes changed its install price from $5.1250 to $6.15.",
    );
    expect(paragraphs[1]).toContain("until 2 January 2027");
    expect(paragraphs[2]).toBe(
      "Your agents with this skill in Grace's workspace: Laptop, Script, and Server.",
    );
  });

  it("says free, not $0, and one agent in the singular", () => {
    const { paragraphs } = priceChangeWords({
      ...NOTICE,
      toChargeCredits: 0,
      agentNames: ["Laptop"],
    });
    expect(paragraphs[0]).toMatch(/to free\.$/);
    expect(paragraphs[2]).toBe(
      "Your agent with this skill in Grace's workspace: Laptop.",
    );
  });
});

describe("skillPriceChangeEmail", () => {
  it("addresses the person, with the key that stops a second send", () => {
    const email = skillPriceChangeEmail(NOTICE);
    expect(email).toMatchObject({
      to: "grace@example.test",
      subject: "New price for ada/notes",
      idempotencyKey: "skill-price-x",
    });
    expect(email.text).toContain("Laptop, Script, and Server");
    expect(email.html).toContain("Grace&#39;s workspace");
  });
});
