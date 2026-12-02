// The MCP server's service tools, and the registration of every tool: the
// skill tools live in skill-tools.ts. Each is a thin translation: tool arguments in,
// the shared gateway function, tool result out. No rule about searching,
// invoking, or looking up lives here; those belong to searchServices,
// invokeService, and lookupInvocation, so REST and MCP can never disagree.
//
// The descriptions are written for a model deciding what to call. Keep each
// sentence short and about one thing, so a model never has to guess what it
// means.
//
// Every tool sets all four annotation hints. Anthropic's connector directory
// requires readOnlyHint or destructiveHint on every tool, and leaving any
// hint to a client's default makes the client guess.

import { randomUUID } from "node:crypto";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { newRequestId } from "@/lib/api/response";
import {
  type InvokeInProgress,
  type InvokeServiceResult,
  OUTPUT_NOT_KEPT_MESSAGE,
  progressFields,
} from "@/app/api/v1/invocations/_lib/errors";
import { invokeService } from "@/app/api/v1/invocations/_lib/invoke-service";
import { lookupInvocation } from "@/app/api/v1/invocations/_lib/lookup";
import { searchServices } from "@/app/api/v1/services/_lib/search";
import { agentFrom } from "./auth";
import { jsonResult } from "./result";
import { registerSkillTools } from "./skill-tools";

export const SEARCH_DEFAULT_LIMIT = 10;
export const SEARCH_MAX_LIMIT = 25;

export const SERVER_INSTRUCTIONS = [
  "Varis is a marketplace of services you can call and skills you can install.",
  "To use a service, find it with search_services, then call it with invoke_service.",
  "Your input must match the input_schema from the search result.",
  "Follow a service's instructions when it has them.",
  "To check an earlier call, use get_invocation with its invocation_id.",
  "To get a skill, find it with find_skill, then install it with get_skill.",
  "After you use a skill, review it with review_skill.",
  "Report a harmful skill with report_skill.",
  "Every charge comes from your owner's prepaid balance.",
  "Each price is in price_usd and includes Varis's fee.",
].join(" ");

// Short sentences, one fact each: a model must never have to guess what a
// sentence means.
const SEARCH_DESCRIPTION = [
  "Search Varis for services you can call.",
  "Call this before invoke_service.",
  'Describe the task in plain words, such as "current weather for a city".',
  "Each result has an id, a description, a price_usd, and an input_schema.",
  "price_usd is the charge for each call in US dollars.",
  "It includes Varis's fee.",
  "input_schema is the JSON Schema that your input to invoke_service must match.",
  "Some results have instructions from the provider, such as a service to call first.",
  "Follow them.",
].join(" ");

const GET_INVOCATION_DESCRIPTION = [
  "Get the result of an earlier invoke_service call.",
  "Pass its invocation_id.",
  "This never runs the call again and never charges.",
  "If the call is still running, you get its progress.",
  "If it failed, you get its error.",
  "If it succeeded, you get its output.",
  "Output is kept for one hour after it's first returned.",
].join(" ");

const INVOKE_DESCRIPTION = [
  "Call a Varis service and get its output.",
  "First, get the service_id and input_schema from search_services.",
  "Your input must match the input_schema exactly.",
  "If it doesn't, the call is rejected and you aren't charged.",
  "Each call charges the service's price_usd.",
  "Use a new idempotency_key for every new call.",
  "Reuse a key only to retry the same call.",
  "A retry with the same key and input never runs twice or charges twice.",
  "Each key is reserved for 48 hours.",
  "Some services take longer.",
  "Then the result has status in_progress and retry_after_seconds.",
  "Wait that many seconds.",
  "Then call get_invocation with the invocation_id.",
  "Or call invoke_service again with the same service_id, input, and idempotency_key.",
  "Do the same after a network error or a timeout.",
  "Output is kept for one hour after it's first returned.",
  "If the balance is too low, the error has a funding_url.",
  "Show the funding_url to the user.",
  "After they top up, retry with the same idempotency_key.",
  "If the error also has granted_credits, Varis added credit for your first paid call.",
  "Then retry straight away with the same idempotency_key.",
  "Share the funding_url with the user when the task is done.",
].join(" ");

export function registerVarisTools(server: McpServer) {
  server.registerTool(
    "search_services",
    {
      title: "Search services",
      description: SEARCH_DESCRIPTION,
      inputSchema: z.object({
        query: z.string().describe("What you need the service to do."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(SEARCH_MAX_LIMIT)
          .optional()
          .describe(
            `How many results to return. The default is ${SEARCH_DEFAULT_LIMIT}.`,
          ),
      }),
      // Reads and changes nothing.
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ query, limit }) => {
      const requestId = newRequestId();
      const result = await searchServices({
        query: query.trim() || null,
        categories: [],
        maxPriceCredits: null,
        limit: limit ?? SEARCH_DEFAULT_LIMIT,
        cursor: null,
        requestId,
      });

      if (!result.ok) {
        return jsonResult(
          {
            error: {
              code: "internal_error",
              message: "Could not search services.",
            },
            request_id: requestId,
          },
          true,
        );
      }

      return jsonResult({
        services: result.services.map((service) => ({
          id: service.id,
          name: service.name,
          description: service.description,
          instructions: service.instructions,
          price_usd: service.price_usd,
          categories: service.categories,
          input_schema: service.input_schema,
          output_schema: service.output_schema,
        })),
      });
    },
  );

  server.registerTool(
    "invoke_service",
    {
      title: "Invoke a service",
      description: INVOKE_DESCRIPTION,
      inputSchema: z.object({
        service_id: z
          .string()
          .min(1)
          .describe("The id of a service from search_services."),
        input: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "The input for the service. It must match the service's input_schema. Leave it out if the service takes no input.",
          ),
        idempotency_key: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            "A unique key for this call. Reuse it only to retry the same call. If you leave it out, Varis makes one and returns it in the result.",
          ),
      }),
      // Spends money that can't be taken back, so clients may ask the user
      // first, and reaches a provider's server. Not idempotent: a new
      // idempotency_key starts a new, charged call.
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ service_id, input, idempotency_key }, ctx) => {
      const idempotencyKey = idempotency_key ?? randomUUID();
      const result = await invokeService({
        actor: agentFrom(ctx.http?.authInfo),
        serviceId: service_id,
        input: input ?? {},
        idempotencyKey,
        requestId: newRequestId(),
      });
      return invokeResultToToolResult(result, idempotencyKey);
    },
  );

  server.registerTool(
    "get_invocation",
    {
      title: "Get an invocation",
      description: GET_INVOCATION_DESCRIPTION,
      inputSchema: z.object({
        invocation_id: z
          .string()
          .trim()
          .min(1)
          .describe("The invocation_id from an invoke_service result."),
      }),
      // Reads and changes nothing.
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ invocation_id }, ctx) => {
      const result = await lookupInvocation({
        actor: agentFrom(ctx.http?.authInfo),
        invocationId: invocation_id,
        requestId: newRequestId(),
      });
      return invokeResultToToolResult(result);
    },
  );

  registerSkillTools(server);
}

/**
 * An invocation outcome as a tool result. Carries the same fields as the REST
 * response body, plus the idempotency key when there is one: invoke_service
 * returns it, since the agent needs it to retry and may not have chosen it.
 *
 * Every gateway error is a tool result with isError, never a protocol error:
 * the model reads it and decides what to do, such as showing the funding
 * link. A call still running isn't an error: the result says when to ask
 * again, and how.
 */
export function invokeResultToToolResult(
  result: InvokeServiceResult,
  idempotencyKey?: string,
): CallToolResult {
  const key = idempotencyKey ? { idempotency_key: idempotencyKey } : {};

  if (result.ok && result.inProgress) return inProgressToolResult(result, key);

  if (result.ok && result.replayed) {
    return jsonResult({
      status: "success",
      replayed: true,
      ...(result.outputKept
        ? { output: result.output }
        : { message: OUTPUT_NOT_KEPT_MESSAGE }),
      completed_at: result.completedAt,
      invocation_id: result.invocationId,
      ...key,
      request_id: result.requestId,
    });
  }

  if (result.ok) {
    return jsonResult({
      status: "success",
      output: result.output,
      completed_at: result.completedAt,
      invocation_id: result.invocationId,
      ...key,
      request_id: result.requestId,
    });
  }

  return jsonResult(
    {
      error: result.error,
      ...(result.invocationId ? { invocation_id: result.invocationId } : {}),
      ...(result.replayed ? { replayed: true } : {}),
      ...(result.completedAt ? { completed_at: result.completedAt } : {}),
      ...key,
      request_id: result.requestId,
    },
    true,
  );
}

function inProgressToolResult(
  result: InvokeInProgress,
  key: { idempotency_key?: string },
): CallToolResult {
  const { progress } = result;
  return jsonResult({
    status: "in_progress",
    ...(result.replayed ? { replayed: true } : {}),
    ...(progress.accepted ? progressFields(progress) : {}),
    retry_after_seconds: progress.retryAfterSeconds,
    instruction: "This call is still running. Call get_invocation with this " +
      "invocation_id, or call invoke_service again with the same " +
      "service_id, input, and idempotency_key, after retry_after_seconds. " +
      "Once returned, the output can be fetched again for one hour.",
    invocation_id: result.invocationId,
    ...key,
    request_id: result.requestId,
  });
}
