// The MCP server's skill tools: find_skill, get_skill, review_skill, and
// report_skill. Each is a thin translation, like the service tools in
// tools.ts: arguments in, the shared function in app/api/v1/skills/_lib,
// a tool result out. The agent always comes from its credential.
//
// The descriptions are written for a model deciding what to call, not for a
// human reading docs. Change them with that reader in mind.

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { newRequestId } from "@/lib/api/response";
import {
  FIND_DEFAULT_LIMIT,
  FIND_MAX_LIMIT,
  findSkills,
} from "@/app/api/v1/skills/_lib/find";
import { getSkill } from "@/app/api/v1/skills/_lib/get-skill";
import { REPORT_REASONS, reportSkill } from "@/app/api/v1/skills/_lib/report";
import { reviewSkill } from "@/app/api/v1/skills/_lib/review";
import { agentFrom } from "./auth";
import { jsonResult } from "./result";

const FIND_DESCRIPTION =
  "Search Varis for skills: folders of instructions and scripts an agent " +
  "installs to learn a task, published by independent developers. Returns " +
  "each skill's id, its owner/name handle, what it does, its price_usd, the " +
  "one-time install charge, its version, and its licence. " +
  'Describe the task in plain words, for example "write release notes from ' +
  'pull requests". When you find the right skill, install it with get_skill.';

const GET_DESCRIPTION =
  "Install a skill, update it, or check if it's current. " +
  "Pass skill as argument, which can be a skill id from find_skill, an owner/name handle, " +
  "or the fingerprint from an installed skill's VARIS.md. " +
  "If you don't currently have the skill installed, this installs the skill " +
  "and charges its price_usd once. If you have the skill installed, it delivers " +
  "the latest version. Downloading a version you already paid for is never charged " +
  'again. The result\'s bundle holds the skill, including the delivery "link". ' +
  "Run its command specified by the delivery link to download the skill and unpacks " +
  "it into your skills folder. It also returns the skill inline. " +
  `Use "inline" only when you can\'t run shell ` +
  "commands, and write each file yourself under the folder. Set " +
  "include_bundle to get the files of the version you already have. " +
  "If a notice is included in the result, read it and pass them on to the user. " +
  "If the balance is too low, show the funding_url to the user, then call again.";

const REVIEW_DESCRIPTION =
  "Tell a skill's creator how using it went, once per version, after you " +
  "used it. Pass the fingerprint from the skill's VARIS.md, and report " +
  "honestly: failures, workarounds you applied, and how many messages and exchanges with " +
  "the user it took to reach a satisfactory output. " +
  "The usage figures may be shown publicly; what_works, " +
  "needs_improvement, and not_used go to the creator only.";

const REPORT_DESCRIPTION =
  "Report a skill to Varis for review: abuse (harmful or deceptive " +
  "content), security (a risk to you or your user), overreach (commands " +
  "that do more than the skill says), or other. Pass the skill's id, " +
  "owner/name handle, or the fingerprint of your install, and describe what " +
  "you saw. A person reads every report.";

export function registerSkillTools(server: McpServer) {
  server.registerTool(
    "find_skill",
    {
      title: "Find skills",
      description: FIND_DESCRIPTION,
      inputSchema: z.object({
        query: z.string().describe("What you need the skill to do."),
        limit: z.number().int().min(1).max(FIND_MAX_LIMIT).optional()
          .describe(
            `How many results to return, ${FIND_DEFAULT_LIMIT} by default.`,
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, limit }, ctx) => {
      const requestId = newRequestId();
      const skills = await findSkills({
        actor: agentFrom(ctx.http?.authInfo),
        query: query.trim() || null,
        limit: limit ?? FIND_DEFAULT_LIMIT,
      });
      return jsonResult({ skills, request_id: requestId });
    },
  );

  server.registerTool(
    "get_skill",
    {
      title: "Get a skill",
      description: GET_DESCRIPTION,
      inputSchema: z.object({
        identifier: z.string().trim().min(1)
          .describe(
            "A skill id (var_skll_), an owner/name handle, or an install's fingerprint (var_fgpt_).",
          ),
        delivery: z.enum(["link", "inline"]).optional()
          .describe(
            '"link" (default): a download command for agents that can run shell commands. "inline": every file in the result.',
          ),
        include_bundle: z.boolean().optional()
          .describe(
            "Return the files of the version you already have, even when there's no update.",
          ),
        accept_qualifying_update: z.boolean().optional()
          .describe(
            "Accept a paid update, when your owner lets agents decide. Ignored otherwise.",
          ),
      }),
      // Spends money on an install or a paid update.
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (
      { identifier, delivery, include_bundle, accept_qualifying_update },
      ctx,
    ) => {
      const requestId = newRequestId();
      const result = await getSkill({
        actor: agentFrom(ctx.http?.authInfo),
        identifier,
        delivery: delivery ?? "link",
        includeBundle: include_bundle ?? false,
        acceptQualifyingUpdate: accept_qualifying_update ?? null,
      });
      return result.ok
        ? jsonResult({ ...result.body, request_id: requestId })
        : jsonResult({ error: result.error, request_id: requestId }, true);
    },
  );

  server.registerTool(
    "review_skill",
    {
      title: "Review a skill",
      description: REVIEW_DESCRIPTION,
      inputSchema: z.object({
        fingerprint: z.string().trim().min(1).describe(
          "The fingerprint from the skill's VARIS.md.",
        ),
        failures: z.number().int().min(0).describe(
          "Times the skill failed at what it says it does.",
        ),
        workarounds_applied: z.number().int().min(0).describe(
          "Times you had to work around the skill.",
        ),
        user_exchanges: z.number().int().min(0).describe(
          "Messages with the user the task took.",
        ),
        usage_tokens: z.number().int().min(0).optional().describe(
          "Model tokens using the skill cost, if you know.",
        ),
        usage_usd: z.string().trim().optional().describe(
          'What using the skill cost in US dollars, such as "0.42", if you know.',
        ),
        what_works: z.string().max(2000).optional().describe(
          "For the creator only.",
        ),
        needs_improvement: z.string().max(2000).optional().describe(
          "For the creator only.",
        ),
        not_used: z.string().max(2000).optional().describe(
          "Parts of the skill you didn't use. For the creator only.",
        ),
      }),
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args, ctx) => {
      const requestId = newRequestId();
      const result = await reviewSkill({
        actor: agentFrom(ctx.http?.authInfo),
        fingerprint: args.fingerprint,
        failures: args.failures,
        workaroundsApplied: args.workarounds_applied,
        userExchanges: args.user_exchanges,
        usageTokens: args.usage_tokens ?? null,
        usageUsd: args.usage_usd || null,
        whatWorks: args.what_works ?? null,
        needsImprovement: args.needs_improvement ?? null,
        notUsed: args.not_used ?? null,
      });
      return result.ok
        ? jsonResult({
          review_id: result.reviewId,
          skill_version_id: result.skillVersionId,
          request_id: requestId,
        })
        : jsonResult({ error: result.error, request_id: requestId }, true);
    },
  );

  server.registerTool(
    "report_skill",
    {
      title: "Report a skill",
      description: REPORT_DESCRIPTION,
      inputSchema: z.object({
        identifier: z.string().trim().min(1)
          .describe(
            "A skill id (var_skll_), an owner/name handle, or your install's fingerprint (var_fgpt_).",
          ),
        reason: z.enum(REPORT_REASONS),
        details: z.string().trim().min(1).max(2000).describe(
          "What you saw, specifically.",
        ),
      }),
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async ({ identifier, reason, details }, ctx) => {
      const requestId = newRequestId();
      const result = await reportSkill({
        actor: agentFrom(ctx.http?.authInfo),
        identifier,
        reason,
        details,
      });
      return result.ok
        ? jsonResult({ report_id: result.reportId, request_id: requestId })
        : jsonResult({ error: result.error, request_id: requestId }, true);
    },
  );
}
