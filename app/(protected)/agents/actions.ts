"use server";

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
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
    reportError(error ?? new Error("create_agent returned no row"), {
      where: "dashboard.create_agent",
      userId: user.id,
    });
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

// Updating limits/categories and revoking now go straight through the
// browser client as tanstack mutations (lib/queries/agent.ts) — RLS already
// scopes those tables to `authenticated`, so a server round-trip only added
// an extra hop. create_agent stays here because it calls a service-role RPC.
