import { beforeEach, describe, expect, it, vi } from "vitest";

// The SQL is pgTAP's job (skill_ledger_test.sql); this covers what the
// server sends and how it maps the answer.
const rpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ adminClient: () => ({ rpc }) }));

import {
  MAX_TRANSACTION_SKILL_LOOKUPS,
  transactionSkills,
} from "./transaction-skills";

const actor = {
  userId: "d0000000-0000-0000-0000-000000000001",
  ownerId: "var_ownr_00000000000001",
};

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: [], error: null });
});

describe("transactionSkills", () => {
  it("asks nothing for no rows", async () => {
    expect(await transactionSkills(actor, [])).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("asks once, as the acting user, with each id once and at most the cap", async () => {
    const ids = Array.from(
      { length: MAX_TRANSACTION_SKILL_LOOKUPS + 5 },
      (_, i) => `var_trxn_${String(i).padStart(14, "0")}`,
    );
    await transactionSkills(actor, [ids[0], ...ids]);

    expect(rpc).toHaveBeenCalledOnce();
    const [name, args] = rpc.mock.calls[0];
    expect(name).toBe("transaction_skills");
    expect(args.arg_user_id).toBe(actor.userId);
    expect(args.arg_transaction_ids).toEqual(
      ids.slice(0, MAX_TRANSACTION_SKILL_LOOKUPS),
    );
  });

  it("maps each row", async () => {
    rpc.mockResolvedValue({
      data: [{
        transaction_id: "var_trxn_00000000000001",
        skill_id: "var_skll_00000000000001",
        skill_name: "notes",
        skill_handle: "ada/notes",
        version_number: 2,
      }],
      error: null,
    });

    expect(await transactionSkills(actor, ["var_trxn_00000000000001"]))
      .toEqual([{
        transactionId: "var_trxn_00000000000001",
        skillId: "var_skll_00000000000001",
        name: "notes",
        handle: "ada/notes",
        versionNumber: 2,
      }]);
  });

  it("throws when the function fails", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "permission denied" },
    });
    await expect(transactionSkills(actor, ["var_trxn_00000000000001"]))
      .rejects.toThrow("transaction_skills failed: 42501");
  });
});
