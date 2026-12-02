// find_skill: skills an agent can install, ranked for the asking agent
// (public.search_skills). Prices are the install charge, the buyer fee
// included, so the price an agent reads is the price it pays.

import { creditsToUsdDecimal } from "@/lib/money";
import { adminClient } from "@/lib/supabase/admin";
import type { AgentActor } from "@/lib/supabase/gateway-actor";

export const FIND_DEFAULT_LIMIT = 10;
export const FIND_MAX_LIMIT = 25;

type SkillRow = {
  id: string;
  handle: string;
  name: string;
  description: string;
  owner_name: string;
  price_credits: number;
  version_number: number;
  licence: string;
  categories: string[];
};

export type FoundSkill = {
  id: string;
  handle: string;
  name: string;
  description: string;
  publisher: string;
  price_usd: string;
  version: number;
  licence: string;
  categories: string[];
};

export async function findSkills(args: { actor: AgentActor; query: string | null; limit: number }): Promise<FoundSkill[]> {
  const { data, error } = await adminClient().rpc("search_skills", {
    arg_query: args.query,
    arg_agent_id: args.actor.agentId,
    arg_limit: args.limit,
  });
  if (error) throw new Error(`search_skills failed: ${error.code}`);
  return (data as SkillRow[]).map((s) => ({
    id: s.id,
    handle: s.handle,
    name: s.name,
    description: s.description,
    publisher: s.owner_name,
    price_usd: creditsToUsdDecimal(s.price_credits),
    version: s.version_number,
    licence: s.licence,
    categories: s.categories,
  }));
}
