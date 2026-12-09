import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { Actor } from "@/lib/supabase/actor";

// The skill behind each skill row in a member's ledger, for the transactions
// page and the dashboard's recent activity.
//
// Read on service_role, because RLS hides the skill from both sides of a
// sale: the buyer can't read another owner's skills, and the seller can't
// read the buyer's deliveries. public.transaction_skills checks the user's
// membership of each row's owner and leaves out the rest.

export type TransactionSkill = {
  transactionId: string;
  skillId: string;
  name: string;
  /** `owner/name`, or null while the seller has no slug. */
  handle: string | null;
  versionNumber: number;
};

/** More than one ledger page asks for, so a page is never cut short. */
export const MAX_TRANSACTION_SKILL_LOOKUPS = 100;

type TransactionSkillRow = {
  transaction_id: string;
  skill_id: string;
  skill_name: string;
  skill_handle: string | null;
  version_number: number;
};

export async function transactionSkills(
  actor: Actor,
  transactionIds: string[],
): Promise<TransactionSkill[]> {
  const ids = [...new Set(transactionIds)].slice(
    0,
    MAX_TRANSACTION_SKILL_LOOKUPS,
  );
  if (ids.length === 0) return [];

  const { data, error } = await adminClient().rpc("transaction_skills", {
    arg_transaction_ids: ids,
    arg_user_id: actor.userId,
  });
  if (error) {
    throw new Error(`transaction_skills failed: ${error.code} ${error.message}`);
  }

  return ((data ?? []) as TransactionSkillRow[]).map((row) => ({
    transactionId: row.transaction_id,
    skillId: row.skill_id,
    name: row.skill_name,
    handle: row.skill_handle,
    versionNumber: row.version_number,
  }));
}
