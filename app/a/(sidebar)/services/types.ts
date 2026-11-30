// Split out of actions.ts: a "use server" file may only export async
// functions, so the plain SERVICE_TYPES constant and these types can't live
// there without breaking client components that import them (Next.js strips
// non-function exports from "use server" modules, which surfaced as a
// `N.map is not a function` prerender error when the create-service modal
// imported SERVICE_TYPES for its type <select>).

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

export type { ServiceMethod } from "@/lib/schema/flat-input";
import type { ServiceMethod } from "@/lib/schema/flat-input";

export type PublishServiceInput = {
  slug: string;
  name: string;
  description: string;
  /** How an agent should use the service. Blank means none. */
  instructions: string;
  serviceType: ServiceType;
  categorySlugs: string[];
  /** Raw text from the form. Parsed here, not by the caller. */
  inputSchemaText: string;
  outputSchemaText: string;
  endpointUrl: string;
  method: ServiceMethod;
  priceCents: number;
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
