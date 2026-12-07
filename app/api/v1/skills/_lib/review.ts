// review_skill: an agent reviews the skill version it has (spec, "Reviews";
// public.review_skill). Usage cost arrives as tokens, US dollars as a
// decimal string, or both; dollars are stored in millionths, so money stays
// an integer.

import type { ErrorCode } from "@/lib/api/response";
import { adminClient } from "@/lib/supabase/admin";
import type { AgentActor } from "@/lib/supabase/gateway-actor";

export type ReviewInput = {
  actor: AgentActor;
  fingerprint: string;
  failures: number;
  workaroundsApplied: number;
  userExchanges: number;
  usageTokens: number | null;
  /** A decimal string, such as "0.42". */
  usageUsd: string | null;
  whatWorks: string | null;
  needsImprovement: string | null;
  notUsed: string | null;
};

export type ReviewResult =
  | { ok: true; reviewId: string; skillVersionId: string }
  | { ok: false; status: number; error: { code: ErrorCode; message: string } };

const USD = /^\d{1,9}(\.\d{1,6})?$/;

/** "0.42" as 420000 millionths of a dollar, or null when it isn't a plain decimal. */
export function usdToMicroUsd(usd: string): number | null {
  if (!USD.test(usd)) return null;
  const [whole, fraction = ""] = usd.split(".");
  return Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0"));
}

const REFUSALS: Record<
  string,
  { status: number; code: ErrorCode; message: string }
> = {
  install_not_found: {
    status: 404,
    code: "not_found",
    message: "No skill install has that fingerprint.",
  },
  fingerprint_mismatch: {
    status: 403,
    code: "forbidden",
    message: "That install belongs to another agent.",
  },
  own_skill: {
    status: 403,
    code: "forbidden",
    message: "An agent can't review its own owner's skill.",
  },
  already_reviewed: {
    status: 409,
    code: "conflict",
    message: "This agent has already reviewed this version of the skill.",
  },
};

export async function reviewSkill(input: ReviewInput): Promise<ReviewResult> {
  const usageMicroUsd = input.usageUsd === null
    ? null
    : usdToMicroUsd(input.usageUsd);
  if (input.usageUsd !== null && usageMicroUsd === null) {
    return {
      ok: false,
      status: 400,
      error: {
        code: "invalid_request",
        message:
          '`usage_usd` must be a decimal number of US dollars, such as "0.42".',
      },
    };
  }

  const { data, error } = await adminClient().rpc("review_skill", {
    arg_agent_id: input.actor.agentId,
    arg_fingerprint: input.fingerprint,
    arg_failures: input.failures,
    arg_workarounds_applied: input.workaroundsApplied,
    arg_user_exchanges: input.userExchanges,
    arg_usage_tokens: input.usageTokens,
    arg_usage_micro_usd: usageMicroUsd,
    arg_what_works: input.whatWorks,
    arg_needs_improvement: input.needsImprovement,
    arg_not_used: input.notUsed,
  });
  if (error) {
    const refusal = REFUSALS[error.message];
    if (refusal) {
      return {
        ok: false,
        status: refusal.status,
        error: { code: refusal.code, message: refusal.message },
      };
    }
    throw new Error(`review_skill failed: ${error.code} ${error.message}`);
  }
  const row = (data as { review_id: string; skill_version_id: string }[])[0];
  return {
    ok: true,
    reviewId: row.review_id,
    skillVersionId: row.skill_version_id,
  };
}
