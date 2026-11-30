"use server";

import { resolveActor } from "@/lib/supabase/actor";
import { centsToCredits } from "@/lib/money";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { revalidatePath } from "next/cache";
import { flatInputProblems, isServiceMethod } from "@/lib/schema/flat-input";
import { isPrivateAddress } from "@/lib/gateway/endpoint-address";
import type { PublishServiceInput, PublishServiceResult } from "./types";

export type { PublishServiceInput, PublishServiceResult };

function parseSchema(text: string, label: string) {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false as const, error: `${label} is not valid JSON.` };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false as const,
      error: `${label} must be a JSON Schema object.`,
    };
  }

  const rootType = (parsed as Record<string, unknown>).type;
  if (rootType !== "object" && rootType !== "array") {
    return {
      ok: false as const,
      error: `${label} needs a root "type" of "object" or "array".`,
    };
  }

  return { ok: true as const, value: parsed as Record<string, unknown> };
}

export async function publishServiceAction(
  input: PublishServiceInput,
): Promise<PublishServiceResult> {
  const resolved = await resolveActor();
  if (!resolved.ok) {
    return { ok: false, error: resolved.error };
  }

  const slug = input.slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug)) {
    return {
      ok: false,
      error:
        "Use 3 to 64 lowercase letters, numbers, and hyphens. Start and end with a letter or number.",
      field: "slug",
    };
  }

  if (!input.name.trim()) {
    return { ok: false, error: "Give the service a name.", field: "name" };
  }

  // Mirrors services_instructions_valid. Blank means none.
  const instructions = input.instructions.trim() || null;
  if (instructions && instructions.length > 2000) {
    return {
      ok: false,
      error: "Keep the instructions to 2,000 characters or fewer.",
      field: "instructions",
    };
  }

  if (input.categorySlugs.length === 0) {
    return {
      ok: false,
      error: "Pick at least one category.",
      field: "categorySlugs",
    };
  }

  if (!input.endpointUrl.startsWith("https://")) {
    return {
      ok: false,
      error: "The endpoint must be https.",
      field: "endpointUrl",
    };
  }

  if (/[?#]/.test(input.endpointUrl)) {
    return {
      ok: false,
      error:
        "The endpoint can't include a query string. Add query values as input fields instead.",
      field: "endpointUrl",
    };
  }

  // The API's publish check, in the dashboard: a local or private address
  // can never be called. lib/gateway/endpoint-address.ts explains the layers.
  let endpointHost: string;
  try {
    endpointHost = new URL(input.endpointUrl.trim()).hostname;
  } catch {
    return { ok: false, error: "The endpoint isn't a valid URL.", field: "endpointUrl" };
  }
  if (
    endpointHost === "localhost" ||
    endpointHost === "host.docker.internal" ||
    isPrivateAddress(endpointHost)
  ) {
    return {
      ok: false,
      error: "The endpoint must be publicly reachable, not a local or private address.",
      field: "endpointUrl",
    };
  }

  if (!isServiceMethod(input.method)) {
    return { ok: false, error: "Method must be GET or POST.", field: "method" };
  }

  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) {
    return {
      ok: false,
      error: "Price must be a whole number of credits, zero or more.",
      field: "priceCents",
    };
  }

  // Parse here so a typo surfaces as a readable message instead of a Postgres
  // error code.
  const inputSchema = parseSchema(input.inputSchemaText, "Input schema");
  if (!inputSchema.ok) {
    return { ok: false, error: inputSchema.error, field: "inputSchemaText" };
  }

  const outputSchema = parseSchema(input.outputSchemaText, "Output schema");
  if (!outputSchema.ok) {
    return { ok: false, error: outputSchema.error, field: "outputSchemaText" };
  }

  // A GET sends the input as query parameters, which cannot nest.
  if (input.method === "GET") {
    const problem = flatInputProblems(inputSchema.value)[0];
    if (problem) {
      const field = problem.path.replace(/^\/properties\//, "");
      return {
        ok: false,
        error: problem.path.startsWith("/properties/")
          ? `Input field "${field}" can't be sent in a GET request. Use flat fields, or switch the method to POST.`
          : "A GET service needs a flat input: text, number, and true-or-false fields, or lists of those. Switch the method to POST for structured input.",
        field: "inputSchemaText",
      };
    }
  }

  const admin = adminClient();
  const { data, error } = await admin
    .rpc("publish_service", {
      arg_owner_id: resolved.actor.ownerId,
      arg_created_by_user_id: resolved.actor.userId,
      arg_slug: slug,
      arg_name: input.name.trim(),
      arg_description: input.description.trim(),
      arg_service_type: input.serviceType,
      arg_category_slugs: input.categorySlugs,
      arg_input_schema: inputSchema.value,
      arg_output_schema: outputSchema.value,
      arg_endpoint_url: input.endpointUrl.trim(),
      arg_price_credits: centsToCredits(input.priceCents),
      arg_version: input.version.trim() || "1.0.0",
      arg_status: input.status,
      arg_method: input.method,
      arg_instructions: instructions,
    })
    .single<{ service_id: string; created: boolean; unchanged: boolean }>();

  if (error || !data) {
    console.error("publish_service failed", error);
    if (error?.code !== "23503") {
      reportError(error ?? new Error("publish_service returned no row"), {
        where: "dashboard.publish_service",
        ownerId: resolved.actor.ownerId,
        userId: resolved.actor.userId,
      });
    }

    // 23503 is the foreign key on category_slug.
    if (error?.code === "23503") {
      return {
        ok: false,
        error: "One of those categories does not exist.",
        field: "categorySlugs",
      };
    }

    return { ok: false, error: "Could not publish the service. Try again." };
  }

  revalidatePath("/a/services");

  return {
    ok: true,
    serviceId: data.service_id,
    outcome: data.unchanged
      ? "unchanged"
      : data.created
      ? "created"
      : "updated",
  };
}
