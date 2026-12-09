import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ browserClient: () => ({}) }));
vi.mock("@/app/a/(users)/transactions/actions", () => ({
  transactionSkillsAction: async () => [],
}));

import {
  isSkillRow,
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_TYPES,
  transactionDescription,
  type TransactionRow,
  type TransactionType,
} from "./transactions";

const NOTES = {
  transactionId: "var_trxn_00000000000001",
  skillId: "var_skll_00000000000001",
  name: "notes",
  handle: "ada/notes",
  versionNumber: 3,
};

function row(
  type: TransactionType,
  overrides: Partial<TransactionRow> = {},
): TransactionRow {
  return {
    id: "var_trxn_00000000000001",
    transaction_type: type,
    credits: -51250,
    gross_credits: 51250,
    fee_credits: 1250,
    status: "settled",
    invocation_id: null,
    parent_transaction_id: null,
    reversal_reason: null,
    grant_reason: null,
    created_at: "2026-12-09T00:00:00Z",
    held_at: null,
    completed_at: "2026-12-09T00:00:00Z",
    invocation: null,
    parent: null,
    skill: null,
    ...overrides,
  };
}

const parent = (type: TransactionType) => ({
  id: "var_trxn_00000000000000",
  transaction_type: type,
});

describe("transaction types", () => {
  it("labels every type, skills included", () => {
    for (const type of TRANSACTION_TYPES) {
      expect(TRANSACTION_TYPE_LABELS[type]).toBeTruthy();
    }
    expect(TRANSACTION_TYPES).toContain("skill_charge");
    expect(TRANSACTION_TYPES).toContain("skill_earning");
  });
});

describe("isSkillRow", () => {
  it("is true for either side of a sale and their reversals", () => {
    expect(isSkillRow(row("skill_charge"))).toBe(true);
    expect(isSkillRow(row("skill_earning"))).toBe(true);
    expect(isSkillRow(row("reversal", { parent: parent("skill_charge") })))
      .toBe(true);
    expect(isSkillRow(row("reversal", { parent: parent("skill_earning") })))
      .toBe(true);
  });

  it("is false for service rows and their reversals", () => {
    expect(isSkillRow(row("invocation"))).toBe(false);
    expect(isSkillRow(row("reversal", { parent: parent("invocation") })))
      .toBe(false);
    expect(isSkillRow(row("reversal"))).toBe(false);
  });
});

describe("transactionDescription for skills", () => {
  it("names the skill by its handle", () => {
    expect(transactionDescription(row("skill_charge", { skill: NOTES })))
      .toBe("ada/notes");
    expect(transactionDescription(row("skill_earning", { skill: NOTES })))
      .toBe("Earned from ada/notes");
  });

  it("falls back to the name without a handle, and to generic text without a skill", () => {
    const unhandled = { ...NOTES, handle: null };
    expect(transactionDescription(row("skill_charge", { skill: unhandled })))
      .toBe("notes");
    expect(transactionDescription(row("skill_charge"))).toBe("Skill purchase");
    expect(transactionDescription(row("skill_earning"))).toBe("Skill earning");
  });

  it("reads a reversed skill charge as a refund and a reversed skill earning as an earning reversed", () => {
    expect(
      transactionDescription(
        row("reversal", { parent: parent("skill_charge"), skill: NOTES }),
      ),
    ).toBe("Refund — ada/notes");
    expect(
      transactionDescription(
        row("reversal", { parent: parent("skill_earning"), skill: NOTES }),
      ),
    ).toBe("Earning reversed — ada/notes");
    expect(
      transactionDescription(row("reversal", { parent: parent("skill_earning") })),
    ).toBe("Earning reversed");
  });
});
