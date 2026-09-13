"use server";

import { adminClient } from "@/lib/supabase/admin";
import { serverClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

export type CreateAgentResult =
  | {
    ok: true;
    agentId: string;
    secret: string;
    displayPrefix: string;
  }
  | { ok: false; error: string };

export async function createAgentAction(input: {
  name: string;
  ownerId: string;
  dailyCreditLimit: number | null;
  perCallCreditLimit: number | null;
  categorySlugs: string[] | null;
}): Promise<CreateAgentResult> {
  const supabase = await serverClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Not signed in." };
  }

  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: "Give the agent a name." };
  }

  // create_agent is granted to service_role only and checks membership itself.
  const admin = adminClient();
  const { data, error } = await admin
    .rpc("create_agent", {
      arg_owner_id: input.ownerId,
      arg_name: name,
      arg_created_by_user_id: user.id,
      arg_daily_credit_limit: input.dailyCreditLimit,
      arg_per_call_credit_limit: input.perCallCreditLimit,
      arg_category_slugs: input.categorySlugs,
    })
    .single<{
      agent_id: string;
      credential_id: string;
      secret: string;
      display_prefix: string;
    }>();

  if (error || !data) {
    console.error("create_agent failed", error);
    return { ok: false, error: "Could not create the agent. Try again." };
    // return { ok: false, error: error.message };
  }

  revalidatePath("/api-keys");

  // The secret is returned here and stored nowhere.
  return {
    ok: true,
    agentId: data.agent_id,
    secret: data.secret,
    displayPrefix: data.display_prefix,
  };
}

export type AgentActionResult = { ok: true } | { ok: false; error: string };

export async function updateAgentLimitsAction(input: {
  agentId: string;
  dailyCreditLimit: number | null;
  perCallCreditLimit: number | null;
}): Promise<AgentActionResult> {
  const supabase = await serverClient();

  // RLS (agents_update) scopes this to members of the agent's owner.
  const { error } = await supabase
    .from("agents")
    .update({
      daily_credit_limit: input.dailyCreditLimit,
      per_call_credit_limit: input.perCallCreditLimit,
    })
    .eq("id", input.agentId);

  if (error) {
    console.error("updateAgentLimitsAction failed", error);
    return { ok: false, error: "Could not update limits. Try again." };
  }

  revalidatePath(`/agents/${input.agentId}`);
  return { ok: true };
}

export async function updateAgentCategoriesAction(input: {
  agentId: string;
  categoryScope: "all" | "listed";
  categorySlugs: string[];
}): Promise<AgentActionResult> {
  const supabase = await serverClient();

  const { error: scopeError } = await supabase
    .from("agents")
    .update({ category_scope: input.categoryScope })
    .eq("id", input.agentId);

  if (scopeError) {
    console.error("updateAgentCategoriesAction failed", scopeError);
    return { ok: false, error: "Could not update categories. Try again." };
  }

  // Simplest correct approach: clear and re-write the listed set. Ignored
  // entirely by the gateway when scope is 'all', so this is safe either way.
  const { error: deleteError } = await supabase
    .from("agent_categories")
    .delete()
    .eq("agent_id", input.agentId);

  if (deleteError) {
    console.error("updateAgentCategoriesAction failed", deleteError);
    return { ok: false, error: "Could not update categories. Try again." };
  }

  if (input.categoryScope === "listed" && input.categorySlugs.length > 0) {
    const { error: insertError } = await supabase
      .from("agent_categories")
      .insert(
        input.categorySlugs.map((slug) => ({
          agent_id: input.agentId,
          category_slug: slug,
        })),
      );

    if (insertError) {
      console.error("updateAgentCategoriesAction failed", insertError);
      return { ok: false, error: "Could not update categories. Try again." };
    }
  }

  revalidatePath(`/agents/${input.agentId}`);
  return { ok: true };
}

export async function revokeAgentAction(
  agentId: string,
): Promise<AgentActionResult> {
  const supabase = await serverClient();

  const { error } = await supabase
    .from("agents")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", agentId);

  if (error) {
    console.error("revokeAgentAction failed", error);
    return { ok: false, error: "Could not revoke the agent. Try again." };
  }

  revalidatePath(`/agents/${agentId}`);
  return { ok: true };
}
