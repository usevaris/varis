"use server";

import {
  type TransactionSkill,
  transactionSkills,
} from "@/lib/skills/dashboard/transaction-skills";
import { resolveActor } from "@/lib/supabase/actor";

// The ledger on the server. Rows themselves load through the browser client
// and RLS (lib/queries/transactions.ts); only what RLS can't show comes from
// here. The user always comes from the session, never from the browser.

export async function transactionSkillsAction(
  transactionIds: string[],
): Promise<TransactionSkill[]> {
  const resolved = await resolveActor();
  if (!resolved.ok) throw new Error(resolved.error);
  return transactionSkills(resolved.actor, transactionIds);
}
