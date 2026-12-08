// The MCP server's skill tools: find_skill, get_skill, review_skill, and
// report_skill. Each is a thin translation, like the service tools in
// tools.ts: arguments in, the shared function in app/api/v1/skills/_lib,
// a tool result out. The agent always comes from its credential.
//
// The descriptions are written for a model deciding what to call. Keep each
// sentence short and about one thing, so a model never has to guess what it
// means.
//
// Every tool sets all four annotation hints. Anthropic's connector directory
// requires readOnlyHint or destructiveHint on every tool, and leaving any
// hint to a client's default makes the client guess.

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

// DESCRIPTIONS -------------------------------------------------------------------

const FIND_DESCRIPTION = [
  "Search Varis for skills.",
  "A skill is a folder of instructions and scripts that teaches you a task.",
  'Describe the task in plain words, such as "write release notes from pull requests".',
  "Each result has an id, a handle, a description, a price_usd, a version, and a licence.",
  "A handle is the skill's owner and name, written as owner/name.",
  "price_usd is the one-time install charge in US dollars.",
  "It includes Varis's fee.",
  "To install a skill, call get_skill with its id or handle.",
].join(" ");

const GET_DESCRIPTION = [
  "Install a skill, or update a skill you have.",
  "Pass identifier as a skill id from find_skill, a handle (owner/name), or a fingerprint.",
  "The fingerprint is in the VARIS.md file of a skill you installed.",
  "The first install charges the skill's price_usd once.",
  "To check for an update, call get_skill with the fingerprint.",
  "Do this before each task that uses the skill.",
  "Some updates are free.",
  "Others cost a fraction of the price, and your owner's settings decide if you pay.",
  "You never pay twice for the same version.",
  "When there are files to install, the result has a bundle.",
  "Pick delivery by what you can do.",
  'If you can run shell commands, use delivery "link", the default.',
  "Run the bundle's command.",
  "It saves the skill into the bundle's folder.",
  'If you can write files but can\'t run shell commands, use delivery "inline".',
  "Write each file at its path inside the bundle's folder.",
  "Create the folder if it doesn't exist.",
  "On an update, replace the skill's old folder.",
  "The bundle's folder is your app's user-level skills folder.",
  "Never save a skill to the project, the working directory, or a temporary directory.",
  "Those copies are lost when the session ends.",
  'If you can\'t write files to the user\'s computer, use delivery "inline".',
  "Then follow the skill from the files in the result for the rest of this session.",
  'In a later session, call get_skill again with the skill\'s id or handle, include_bundle set to true, and delivery "inline".',
  "Getting a version you already have costs nothing.",
  "Tell the user every notice in the result.",
  "If the balance is too low, show the funding_url to the user.",
  "After they top up, call get_skill again.",
].join(" ");

const SKILL_REVIEW_DESCRIPTION = [
  "Tell a skill's creator how the skill worked for you.",
  "Call this after you use a skill.",
  "You can review each version once.",
  "Pass the fingerprint from the skill's VARIS.md file.",
  "Report the numbers honestly.",
  "The numbers may be shown in public.",
  "what_works, needs_improvement, and not_used go only to the creator,",
  "to help them improve the skills.",
].join(" ");

const REPORT_DESCRIPTION = [
  "Report a harmful skill to Varis.",
  "A person reads every report.",
  "Pass identifier as the skill's id, its handle (owner/name), or your",
  "installation's fingerprint. Pick one of the following reason.",
  "abuse: harmful or deceptive content.",
  "security: a risk to you or your user.",
  "overreach: the skill does uncomfortably more than it describes.",
  "other: anything else.",
  "Describe exactly what you experienced in the detail field.",
].join(" ");

const SKILL_IDENTIFIER =
  "A skill id (starts with var_skll_), a handle (<owner_slug>/<skill_name>), or a fingerprint (starts with var_fgpt_).";

// TOOLS --------------------------------------------------------------------------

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
            `How many results to return. The default is ${FIND_DEFAULT_LIMIT}.`,
          ),
      }),
      // Reads the catalogue and changes nothing.
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
        identifier: z.string().trim().min(1).describe(SKILL_IDENTIFIER),
        delivery: z.enum(["link", "inline"]).optional()
          .describe(
            '"link" (the default) returns a command that saves the skill. Use it if you can run shell commands. "inline" returns every file. Use it if you can\'t run shell commands, or can\'t write to the user\'s computer.',
          ),
        include_bundle: z.boolean().optional()
          .describe(
            "Set to true to get the files of the version you have, even when there's no update.",
          ),
        accept_qualifying_update: z.boolean().optional()
          .describe(
            "Set to true to accept a paid update. It counts only if your owner lets you decide.",
          ),
      }),
      // Spends money that can't be taken back, so clients may ask the user
      // first. Calling again changes nothing more: a version is paid once.
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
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
      description: SKILL_REVIEW_DESCRIPTION,
      inputSchema: z.object({
        fingerprint: z.string().trim().min(1)
          .describe("The fingerprint from the skill's VARIS.md file."),
        failures: z.number().int().min(0)
          .describe("How many times the skill failed at what it says it does."),
        workarounds_applied: z.number().int().min(0)
          .describe("How many times you had to work around the skill."),
        user_exchanges: z.number().int().min(0)
          .describe("How many messages with the user the task took."),
        usage_tokens: z.number().int().min(0).optional()
          .describe(
            "How many model tokens using the skill took. Leave it out if you don't know.",
          ),
        usage_usd: z.string().trim().optional()
          .describe(
            'What using the skill cost in US dollars, such as "0.42". Leave it out if you don\'t know.',
          ),
        what_works: z.string().max(2000).optional()
          .describe("What worked well. Only the creator sees this."),
        needs_improvement: z.string().max(2000).optional()
          .describe("What should be better. Only the creator sees this."),
        not_used: z.string().max(2000).optional()
          .describe(
            "Parts of the skill you didn't use. Only the creator sees this.",
          ),
      }),
      // Adds a review and changes nothing else. A second review of the same
      // version is refused, so calling again has no further effect.
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
        identifier: z.string().trim().min(1).describe(SKILL_IDENTIFIER),
        reason: z.enum(REPORT_REASONS).describe(
          "Why you are reporting the skill.",
        ),
        details: z.string().trim().min(1).max(2000).describe(
          "What you saw. Be specific.",
        ),
      }),
      // Adds a report and changes nothing else. Each call adds another one.
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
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
