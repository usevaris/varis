// The MCP server's service tools, and the registration of every tool: the
// skill tools live in skill-tools.ts. Each is a thin translation: tool arguments in,
// the shared gateway function, tool result out. No rule about searching,
// invoking, or looking up lives here; those belong to searchServices,
// invokeService, and lookupInvocation, so REST and MCP can never disagree.
//
// The descriptions are written for a model deciding what to call, not for a
// human reading docs. Change them with that reader in mind.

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

export const SERVER_INSTRUCTIONS =
  "Varis is a marketplace of services an agent can call and skills an agent " +
  "can install. Find a service with search_services, then call it with " +
  "invoke_service, passing input that matches the input_schema from the " +
  "search result. Follow a service's instructions when it has them. To check " +
  "on an earlier invocation, call get_invocation with its invocation_id. Find " +
  "a skill with find_skill and install or update it with get_skill; review it " +
  "with review_skill after using it, and report a harmful one with " +
  "report_skill. Everything is charged to the agent's owner's prepaid balance " +
  "at the listed price_usd, which includes Varis's fee.";

const SEARCH_DESCRIPTION =
  "Search the Varis marketplace for services you can invoke. Always use this " +
  "before invoke_service: it returns each service's id, what it does, its " +
  "price_usd, the exact US dollar charge per invocation including Varis's " +
  "fee, and its input_schema, the JSON Schema that " +
  "invoke_service's input must match. Some services also return instructions " +
  "from their provider, such as another service to call first: follow them. " +
  "When searching, describe the task in " +
  'plain words, for example "current weather for a city".';

const GET_INVOCATION_DESCRIPTION =
  "Get the outcome of an earlier invoke_service call by its invocation_id, " +
  "without running it again or charging. Returns the same result a retry " +
  "with the same idempotency_key would: the progress of one still running, " +
  "the output of a successful one, for one hour after it was first " +
  "returned, or the error of a failed one.";

const INVOKE_DESCRIPTION =
  "Invoke a Varis service and get its output. Get the service_id and the " +
  "input_schema from search_services first; input must match that " +
  "input_schema exactly, or the invocation is rejected without being charged. " +
  "Each invocation is charged the service's price_usd from search_services. " +
  "Some services take longer: then the result has status in_progress and " +
  "retry_after_seconds. After that many seconds, call get_invocation with " +
  "the invocation_id, or call invoke_service again with the same service_id, " +
  "input, and idempotency_key. Do the same after a network error or a " +
  "timeout. A retry with the same idempotency_key and input never runs the " +
  "invocation twice or charges twice; it returns the invocation's progress, " +
  "its error, or its output, which can be fetched again for one hour after " +
  "it was first returned. Idempotency keys are reserved for 48 hours. A new " +
  "idempotency_key always starts a new, charged invocation, so use one for " +
  "every new invocation. If the balance " +
  "is too low, the error includes funding_url: show that link to the user " +
  "so they can top up, then retry with the same idempotency_key. If that error " +
  "also has granted_credits, Varis has added credit for this first paid call: " +
  "retry straight away with the same idempotency_key, and share the funding_url " +
  "with the user once the task is done.";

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
            `How many results to return, ${SEARCH_DEFAULT_LIMIT} by default.`,
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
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
            "The input for the service, matching its input_schema. Omit it for a service that takes no input.",
          ),
        idempotency_key: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            "A unique key for this call. Reuse it only to retry the same call. One is generated when omitted, and returned in the result.",
          ),
      }),
      // Spends money and reaches a third-party server. Not read-only, and
      // left to the client's default for destructive, so it can ask the user.
      annotations: { readOnlyHint: false, openWorldHint: true },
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
      annotations: { readOnlyHint: true, openWorldHint: false },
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
