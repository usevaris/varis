// get_skill: an agent asks for a skill, and gets it installed, updated, or
// confirmed current, with its bundle (spec, "MCP tools"). Shared by the MCP
// tool and, in Phase 11, the REST route, so the two can never disagree.
//
//   1. Resolve what was asked for: a skill ID (var_skll_), an owner/name
//      handle, or a fingerprint (var_fgpt_). A fingerprint that belongs to
//      another agent is the mismatch case: "this skill isn't licensed to
//      this agent", with an offer to buy a copy of its own.
//   2. An agent with no install of the skill installs it (install_skill),
//      paying the install price. A first paid action the balance can't
//      cover earns the first-action grant, as a first paid call does.
//   3. An agent with an install gets the latest approved version
//      (deliver_skill_update), charged by tier as its owner allows, or keeps
//      the version it has, with a notice saying why.
//      Every check on an existing copy adds to its version's usage count
//      (record_skill_check_in), before the agent is matched to the
//      fingerprint: VARIS.md asks for a check before each task, so even a
//      copied skill that's turned away shows it's in use.
//   4. The bundle: a 10-minute download link with its SHA-256 and the
//      command that unpacks it into the agent's app's skills folder, or
//      every file inline, for an agent without a shell. Sent on an install
//      or an update, and on request (include_bundle) otherwise.
//
// The agent comes from its credential; nothing here trusts the arguments
// for who is asking.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ErrorCode } from "@/lib/api/response";
import { reportError } from "@/lib/error-reporting";
import { creditsToUsdDecimal } from "@/lib/money";
import { createFundingLink } from "@/lib/payments/funding-link";
import { adminClient } from "@/lib/supabase/admin";
import type { AgentActor } from "@/lib/supabase/gateway-actor";
import { createBundleLink } from "@/lib/skills/delivery/bundle-link";
import {
  skillsFolderFor,
  unpackCommand,
} from "@/lib/skills/delivery/client-folders";
import {
  deliveredArchive,
  deliveredBundle,
} from "@/lib/skills/delivery/deliver";
import {
  FINGERPRINT,
  resolveSkillId,
  resolveSkillIdFromFingerprint,
} from "./resolve";

export type SkillDelivery = "link" | "inline";

export type GetSkillInput = {
  actor: AgentActor;
  /** A skill ID, an owner/name handle, or a fingerprint. */
  identifier: string;
  delivery: SkillDelivery;
  includeBundle: boolean;
  /** Counts only when the owner's setting is agent_decides. */
  acceptQualifyingUpdate: boolean | null;
};

export type SkillBundle =
  | {
    delivery: "link";
    url: string;
    sha256: string;
    expires_at: string;
    folder: string;
    command: string;
  }
  | {
    delivery: "inline";
    folder: string;
    files: {
      path: string;
      encoding: "utf8" | "base64";
      content: string;
      executable: boolean;
    }[];
  };

export type GetSkillStatus =
  | "installed"
  | "updated"
  | "up_to_date"
  | "update_declined"
  | "update_unpaid";

export type GetSkillSuccess = {
  ok: true;
  body: {
    status: GetSkillStatus;
    skill: { id: string; handle: string; name: string; version: number };
    fingerprint: string;
    charged_usd: string;
    notices: string[];
    bundle?: SkillBundle;
    funding_url?: string;
  };
};

export type GetSkillFailure = {
  ok: false;
  status: number;
  error: { code: ErrorCode; message: string; [key: string]: unknown };
};

export type GetSkillResult = GetSkillSuccess | GetSkillFailure;

export const NOT_LICENSED_MESSAGE =
  "This skill isn't licensed to this agent on Varis. Each agent needs its own copy.";

/** Installs, updates, or confirms a skill for the asking agent. */
export async function getSkill(input: GetSkillInput): Promise<GetSkillResult> {
  const db = adminClient();
  const { actor } = input;
  const ref = input.identifier.trim();

  // 1. What was asked for. A fingerprint names an install directly, and
  // only its own agent may use it.
  if (FINGERPRINT.test(ref)) {
    await recordCheckIn(db, actor, ref);
    const install = await resolveSkillIdFromFingerprint(db, ref);
    if (!install) {
      return notFound("No skill installation has that fingerprint.");
    }
    if (install.agentId !== actor.agentId) {
      return notLicensed(db, install.skillId);
    }
    return update(db, input, ref);
  }

  // A skill ID, or an owner/name handle looked up by owner slug and name.
  const skillId = await resolveSkillId(db, ref);
  if (skillId === undefined) {
    return failure(
      400,
      "invalid_request",
      "`identifier` must be a skill ID (var_skll_), an owner/name handle, or a fingerprint (var_fgpt_).",
    );
  }
  if (skillId === null) return notFound("No skill matches that.");

  // 2 and 3. The agent's live install of this skill, or of the skill it
  // replaced: that one moves here on delivery, free, rather than the agent
  // buying it again.
  const fingerprint = await liveInstall(db, actor.agentId, skillId);
  if (!fingerprint) return install(db, input, skillId);
  await recordCheckIn(db, actor, fingerprint);
  return update(db, input, fingerprint);
}

// RESOLVING ----------------------------------------------------------------------

/** The agent's live install of the skill, or of a skill it succeeded. */
export async function liveInstall(
  db: SupabaseClient,
  agentId: string,
  skillId: string,
): Promise<string | null> {
  const { data: predecessors, error: predecessorError } = await db
    .from("skills").select("id").eq("successor_skill_id", skillId)
    .overrideTypes<{ id: string }[], { merge: false }>();
  if (predecessorError) {
    throw new Error(`skills read failed: ${predecessorError.code}`);
  }

  const { data, error } = await db
    .from("skill_installs")
    .select("fingerprint, skill_id")
    .eq("agent_id", agentId)
    .is("closed_at", null)
    .in("skill_id", [skillId, ...(predecessors ?? []).map((p) => p.id)])
    .overrideTypes<
      { fingerprint: string; skill_id: string }[],
      { merge: false }
    >();
  if (error) throw new Error(`skill_installs read failed: ${error.code}`);
  const rows = data ?? [];
  return (rows.find((r) => r.skill_id === skillId) ?? rows[0])?.fingerprint ??
    null;
}

// INSTALLING ---------------------------------------------------------------------

export type InstallRow = {
  agent_id: string;
  fingerprint: string;
  skill_version_id: string;
  charged_credits: number;
  /** False when the agent already had the skill: nothing was charged. */
  installed: boolean;
};

async function install(
  db: SupabaseClient,
  input: GetSkillInput,
  skillId: string,
): Promise<GetSkillResult> {
  const { actor } = input;
  const call = {
    ownerId: actor.ownerId,
    skillId,
    agentIds: [actor.agentId],
    userId: null,
  };
  let attempt = await callInstall(db, call);

  // A first paid action the balance can't cover earns the first-action
  // grant when the grant covers it; then install again.
  if ("problem" in attempt && attempt.problem === "insufficient_funds") {
    const granted = await grantFirstActionCredits(
      db,
      actor.ownerId,
      await installChargeCredits(db, skillId),
    );
    if (granted > 0) attempt = await callInstall(db, call);
  }

  if ("problem" in attempt) return installRefusal(attempt, actor.ownerId);
  const row = attempt.rows[0];
  return deliver(db, input, {
    status: "installed",
    fingerprint: row.fingerprint,
    versionId: row.skill_version_id,
    chargedCredits: row.charged_credits,
    notices: [],
    sendBundle: true,
  });
}

export type InstallAttempt = { rows: InstallRow[] } | {
  problem: string;
  detail: string | null;
};

/**
 * install_skill, all or none: an agent installing for itself (userId null),
 * or a member installing on their agents from the CLI. A refusal comes back
 * as its code for the caller to word.
 */
export async function callInstall(
  db: SupabaseClient,
  args: {
    ownerId: string;
    skillId: string;
    agentIds: string[];
    userId: string | null;
  },
): Promise<InstallAttempt> {
  const { data, error } = await db.rpc("install_skill", {
    arg_owner_id: args.ownerId,
    arg_skill_id: args.skillId,
    arg_agent_ids: args.agentIds,
    arg_user_id: args.userId,
  });
  if (error) {
    if (KNOWN_INSTALL_PROBLEMS.has(error.message)) {
      return { problem: error.message, detail: error.details };
    }
    throw new Error(`install_skill failed: ${error.code} ${error.message}`);
  }
  return { rows: data as InstallRow[] };
}

const KNOWN_INSTALL_PROBLEMS = new Set([
  "not_a_member",
  "insufficient_funds",
  "per_call_limit_exceeded",
  "daily_limit_exceeded",
  "skill_not_found",
  "skill_deprecated",
  "skill_unavailable",
  "agent_not_eligible",
]);

function installRefusal(
  attempt: { problem: string; detail: string | null },
  ownerId: string,
): GetSkillFailure {
  switch (attempt.problem) {
    case "insufficient_funds": {
      const shortfallCredits = Number(attempt.detail) || 0;
      return failure(
        402,
        "insufficient_funds",
        "The available balance is too low for this install. Show the funding_url to the user so they can top up, then call get_skill again.",
        {
          shortfall_usd: creditsToUsdDecimal(shortfallCredits),
          funding_url: createFundingLink({ ownerId, shortfallCredits }),
        },
      );
    }
    case "per_call_limit_exceeded":
      return failure(
        403,
        "forbidden",
        "This install costs more than the agent's per-call limit allows.",
      );
    case "daily_limit_exceeded":
      return failure(
        403,
        "forbidden",
        "The agent has reached its daily spend limit.",
      );
    case "skill_deprecated":
      return failure(
        404,
        "not_found",
        attempt.detail
          ? `This skill was replaced. Call get_skill with ${attempt.detail} instead.`
          : "This skill is no longer available.",
      );
    case "skill_unavailable":
      return failure(
        404,
        "not_found",
        "This skill has no version available yet.",
      );
    case "agent_not_eligible":
      return failure(403, "forbidden", "This agent can't install skills.");
    default:
      return notFound("No skill matches that.");
  }
}

/** What installing the skill charges, the buyer fee included. */
async function installChargeCredits(
  db: SupabaseClient,
  skillId: string,
): Promise<number> {
  const { data, error } = await db.rpc("search_skills", {
    arg_skill_id: skillId,
  });
  if (error) throw new Error(`search_skills failed: ${error.code}`);
  return (data as { price_credits: number }[])[0]?.price_credits ?? 0;
}

/** The owner's first-action grant for this charge, or 0. */
async function grantFirstActionCredits(
  db: SupabaseClient,
  ownerId: string,
  chargeCredits: number,
): Promise<number> {
  if (chargeCredits <= 0) return 0;
  const { data, error } = await db.rpc("grant_first_invocation_credits", {
    arg_owner_id: ownerId,
    arg_charge_credits: chargeCredits,
  });
  if (error) return 0;
  return typeof data === "number" ? data : 0;
}

// UPDATING -----------------------------------------------------------------------

type UpdateRow = {
  status: "up_to_date" | "updated" | "declined" | "unpaid";
  fingerprint: string;
  skill_version_id: string;
  tier: string | null;
  charged_credits: number;
  problem: string | null;
  shortfall_credits: number | null;
  replaced_skill_id: string | null;
};

async function update(
  db: SupabaseClient,
  input: GetSkillInput,
  fingerprint: string,
): Promise<GetSkillResult> {
  const outcome = await deliverSkillUpdate(db, {
    agentId: input.actor.agentId,
    ownerId: input.actor.ownerId,
    fingerprint,
    acceptQualifyingUpdate: input.acceptQualifyingUpdate,
  });
  if ("ok" in outcome) return outcome;
  return deliver(db, input, outcome);
}

export type DeliveryOutcome = {
  status: GetSkillStatus;
  fingerprint: string;
  versionId: string;
  chargedCredits: number;
  notices: string[];
  /** True when the agent moved to a new version and needs its files. */
  sendBundle: boolean;
  fundingUrl?: string;
  /**
   * True when a paid update was declined only for want of the asker's
   * consent (the owner's setting is Agent decides), so asking again with
   * accept_qualifying_update would take it.
   */
  awaitingAcceptance?: boolean;
};

/**
 * Moves one agent's install to the latest approved version, as its owner's
 * consent allows, with a notice for anything the agent or person asking
 * should know. Shared by get_skill and the CLI's installs route; only
 * get_skill counts the call as a check-in.
 */
export async function deliverSkillUpdate(
  db: SupabaseClient,
  args: {
    agentId: string;
    ownerId: string;
    fingerprint: string;
    acceptQualifyingUpdate: boolean | null;
  },
): Promise<DeliveryOutcome | GetSkillFailure> {
  const { data, error } = await db.rpc("deliver_skill_update", {
    arg_agent_id: args.agentId,
    arg_fingerprint: args.fingerprint,
    arg_accept_qualifying: args.acceptQualifyingUpdate,
  });
  if (error) {
    if (error.message === "install_closed") {
      return notFound(
        "This install was replaced. Ask for the skill by its ID or handle.",
      );
    }
    throw new Error(
      `deliver_skill_update failed: ${error.code} ${error.message}`,
    );
  }
  const row = (data as UpdateRow[])[0];

  // Worded for either reader: an agent through get_skill, or a person
  // through the CLI. Both pass accept_qualifying_update the same way.
  const notices: string[] = [];
  if (row.replaced_skill_id) {
    notices.push(
      `The skill you had, ${row.replaced_skill_id}, was deprecated. This is its successor, delivered in its place at no charge.`,
    );
  }
  let fundingUrl: string | undefined;
  if (row.status === "declined") {
    notices.push(
      row.problem === "needs_acceptance"
        ? `A paid ${row.tier} update is available. To accept it, ask again with accept_qualifying_update set to true. Until then, the version you have stays.`
        : `A paid ${row.tier} update is available, but the owner's settings don't accept paid updates. The version you have stays.`,
    );
  }
  if (row.status === "unpaid") {
    if (row.problem === "insufficient_funds") {
      const shortfallCredits = row.shortfall_credits ?? 0;
      fundingUrl = createFundingLink({
        ownerId: args.ownerId,
        shortfallCredits,
      });
      notices.push(
        `A paid ${row.tier} update is available, but the balance is ${
          creditsToUsdDecimal(shortfallCredits)
        } USD short. Top up at the funding_url. Until then, the version you have stays.`,
      );
    } else {
      notices.push(
        `A paid ${row.tier} update is available, but it's over the agent's spend limit. The version you have stays.`,
      );
    }
  }

  return {
    status: ({
      up_to_date: "up_to_date",
      updated: "updated",
      declined: "update_declined",
      unpaid: "update_unpaid",
    } as const)[row.status],
    fingerprint: row.fingerprint,
    versionId: row.skill_version_id,
    chargedCredits: row.charged_credits,
    notices,
    sendBundle: row.status === "updated",
    fundingUrl,
    ...(row.status === "declined" && row.problem === "needs_acceptance"
      ? { awaitingAcceptance: true }
      : {}),
  };
}

/**
 * Adds one to the usage count of the version a copy has. Best effort: a
 * usage estimate never fails the agent's call, so a failure is reported and
 * the call goes on.
 */
async function recordCheckIn(
  db: SupabaseClient,
  actor: AgentActor,
  fingerprint: string,
): Promise<void> {
  const { error } = await db.rpc("record_skill_check_in", {
    arg_fingerprint: fingerprint,
  });
  if (error) {
    reportError(error, {
      where: "skills.record_skill_check_in",
      agentId: actor.agentId,
      ownerId: actor.ownerId,
    });
  }
}

// DELIVERING ---------------------------------------------------------------------

async function deliver(
  db: SupabaseClient,
  input: GetSkillInput,
  outcome: DeliveryOutcome,
): Promise<GetSkillSuccess> {
  const body: GetSkillSuccess["body"] = {
    status: outcome.status,
    skill: await describeVersion(db, outcome.versionId),
    fingerprint: outcome.fingerprint,
    charged_usd: creditsToUsdDecimal(outcome.chargedCredits),
    notices: outcome.notices,
    ...(outcome.fundingUrl ? { funding_url: outcome.fundingUrl } : {}),
  };
  if (outcome.sendBundle || input.includeBundle) {
    body.bundle = await bundleFor(
      db,
      input,
      outcome.versionId,
      outcome.fingerprint,
    );
  }
  return { ok: true, body };
}

/** A version's skill, handle, and number, read upwards in one query. */
export async function describeVersion(
  db: SupabaseClient,
  versionId: string,
): Promise<GetSkillSuccess["body"]["skill"]> {
  const { data: version, error } = await db
    .from("skill_versions")
    .select("number, skills (id, name, owners (slug))")
    .eq("id", versionId)
    .single()
    .overrideTypes<{
      number: number;
      skills: { id: string; name: string; owners: { slug: string } };
    }, { merge: false }>();
  if (error) throw new Error(`skill_versions read failed: ${error.code}`);
  return {
    id: version.skills.id,
    handle: `${version.skills.owners.slug}/${version.skills.name}`,
    name: version.skills.name,
    version: version.number,
  };
}

/** The bundle as a link and unpack command, or inline files. */
async function bundleFor(
  db: SupabaseClient,
  input: GetSkillInput,
  versionId: string,
  fingerprint: string,
): Promise<SkillBundle> {
  const folder = skillsFolderFor(await clientName(db, input.actor.agentId));

  if (input.delivery === "inline") {
    const bundle = await deliveredBundle({ versionId, fingerprint });
    if (!bundle) throw new Error(`skill version ${versionId} vanished`);
    return {
      delivery: "inline",
      folder,
      files: bundle.files.map((f) => ({
        path: f.path,
        executable: f.executable,
        ...encodeFile(f.bytes),
      })),
    };
  }
  return linkBundle(versionId, fingerprint, folder);
}

export type LinkBundle = Extract<SkillBundle, { delivery: "link" }>;

/** A 10-minute download link for one install's bundle, and its unpack command. */
export async function linkBundle(
  versionId: string,
  fingerprint: string,
  folder: string,
): Promise<LinkBundle> {
  const archive = await deliveredArchive({ versionId, fingerprint });
  if (!archive) throw new Error(`skill version ${versionId} vanished`);
  const link = createBundleLink({ versionId, fingerprint });
  return {
    delivery: "link",
    url: link.url,
    sha256: archive.sha256,
    expires_at: link.expiresAt.toISOString(),
    folder,
    command: unpackCommand(link.url, folder),
  };
}

/** The app the agent runs in, as its OAuth client registered it. */
export async function clientName(
  db: SupabaseClient,
  agentId: string,
): Promise<string | null> {
  const { data, error } = await db
    .from("agents").select("client_name").eq("id", agentId).single()
    .overrideTypes<{ client_name: string | null }, { merge: false }>();
  if (error) throw new Error(`agents read failed: ${error.code}`);
  return data.client_name;
}

/** A file's bytes as UTF-8 text when they are text, otherwise base64. */
export function encodeFile(
  bytes: Uint8Array,
): { encoding: "utf8" | "base64"; content: string } {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text.includes("\0")) return { encoding: "utf8", content: text };
  } catch {
    // Not UTF-8: fall through to base64.
  }
  return { encoding: "base64", content: Buffer.from(bytes).toString("base64") };
}

// FAILURES -----------------------------------------------------------------------

/** Another agent's install: not licensed here, with an offer of a copy of its own. */
async function notLicensed(
  db: SupabaseClient,
  skillId: string,
): Promise<GetSkillFailure> {
  const { data, error } = await db.rpc("search_skills", {
    arg_skill_id: skillId,
  });
  if (error) throw new Error(`search_skills failed: ${error.code}`);
  const listing =
    (data as { id: string; handle: string; price_credits: number }[])[0];
  return failure(
    403,
    "forbidden",
    NOT_LICENSED_MESSAGE,
    listing
      ? {
        offer: {
          skill_id: listing.id,
          handle: listing.handle,
          price_usd: creditsToUsdDecimal(listing.price_credits),
          how:
            `To buy this agent its own copy, call get_skill with identifier: "${listing.id}".`,
        },
      }
      : {},
  );
}

export function notFound(message: string): GetSkillFailure {
  return failure(404, "not_found", message);
}

export function failure(
  status: number,
  code: ErrorCode,
  message: string,
  extra: Record<string, unknown> = {},
): GetSkillFailure {
  return { ok: false, status, error: { code, message, ...extra } };
}
