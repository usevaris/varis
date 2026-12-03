import "server-only";
import { queueEmail } from "@/lib/email/queue";
import { skillPriceChangeEmail } from "@/lib/email/skill-price-change";
import { reportError } from "@/lib/error-reporting";
import { adminClient } from "@/lib/supabase/admin";
import type { PipelineReport } from "./pipeline";

// Telling people about a price change (spec, "Price changes"; N5), after a
// push or an upload publishes one. The pipeline marks each skill whose price
// changed (SkillReport.priceChange); for each, the database names everyone
// whose agents have it (public.skill_price_change_recipients), and each gets
// one email through the queue.
//
// Best effort: the price has changed either way, so a failure here is
// reported and never fails the publish. The idempotency key names the skill,
// the change's moment, and the person, so a retried push sends nothing new.

type Recipient = {
  user_id: string;
  email: string;
  workspace_name: string;
  handle: string;
  agent_names: string[];
  from_charge_credits: number;
  to_charge_credits: number;
  changed_at: string;
};

export async function notifyPriceChanges(
  report: PipelineReport,
  ownerId: string,
): Promise<void> {
  for (const skill of report.skills) {
    const change = skill.priceChange;
    if (!change) continue;
    try {
      const { data, error } = await adminClient().rpc(
        "skill_price_change_recipients",
        {
          arg_skill_id: change.skillId,
          arg_from_credits: change.fromCredits,
          arg_to_credits: change.toCredits,
        },
      );
      if (error) {
        throw new Error(`skill_price_change_recipients failed: ${error.code}`);
      }
      for (const r of (data ?? []) as Recipient[]) {
        const changedAt = new Date(r.changed_at);
        // queueEmail never throws, and reports its own failures.
        await queueEmail(skillPriceChangeEmail({
          to: r.email,
          skillId: change.skillId,
          handle: r.handle,
          workspaceName: r.workspace_name,
          agentNames: r.agent_names,
          fromChargeCredits: r.from_charge_credits,
          toChargeCredits: r.to_charge_credits,
          changedAt,
          idempotencyKey: `skill-price-${change.skillId}-${changedAt.getTime()}-${r.user_id}`,
        }));
      }
    } catch (error) {
      reportError(error, { where: "skills.price_change_notice", ownerId });
    }
  }
}
