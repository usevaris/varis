"use server";

import { resolveActor } from "@/lib/supabase/actor";
import { adminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

export const SERVICE_TYPES = [
  "data",
  "content",
  "tool",
  "skill",
  "compute",
  "memory",
  "storage",
  "model",
  "messaging",
] as const;

export type ServiceType = (typeof SERVICE_TYPES)[number];

export type PublishServiceInput = {
  slug: string;
  name: string;
  description: string;
  serviceType: ServiceType;
  categorySlugs: string[];
  /** Raw text from the form. Parsed here, not by the caller. */
  inputSchemaText: string;
  outputSchemaText: string;
  endpointUrl: string;
  priceCredits: number;
  version: string;
  status: "draft" | "published" | "disabled";
};

export type PublishServiceResult =
  | {
    ok: true;
    serviceId: string;
    /** created, updated, or unchanged. The form shows which. */
    outcome: "created" | "updated" | "unchanged";
  }
  | { ok: false; error: string; field?: keyof PublishServiceInput };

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

  if (!Number.isInteger(input.priceCredits) || input.priceCredits < 0) {
    return {
      ok: false,
      error: "Price must be a whole number of credits, zero or more.",
      field: "priceCredits",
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

  const admin = adminClient();
  const { data, error } = await admin
    .rpc("publish_service", {
      arg_owner_id: resolved.actor.ownerId,
      arg_slug: slug,
      arg_name: input.name.trim(),
      arg_description: input.description.trim(),
      arg_service_type: input.serviceType,
      arg_category_slugs: input.categorySlugs,
      arg_input_schema: inputSchema.value,
      arg_output_schema: outputSchema.value,
      arg_endpoint_url: input.endpointUrl.trim(),
      arg_price_credits: input.priceCredits,
      arg_version: input.version.trim() || "1.0.0",
      arg_status: input.status,
    })
    .single<{ service_id: string; created: boolean; unchanged: boolean }>();

  if (error || !data) {
    console.error("publish_service failed", error);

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

  revalidatePath("/services");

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
