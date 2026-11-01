import { browserClient } from "@/lib/supabase/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { publishServiceAction } from "@/app/(protected)/services/actions";
import type {
  PublishServiceInput,
  ServiceType,
} from "@/app/(protected)/services/types";
import { EMPTY_OBJECT_SCHEMA } from "@/lib/schema/json-schema";
import { fetchWorkspace } from "@/lib/queries/identity";
import type { ServiceMethod } from "@/lib/schema/flat-input";
import {
  type InvocationStatus,
  pageRange,
  REQUESTS_QUERY_OPTIONS,
  type RequestsPage,
  toRequestsPage,
} from "@/lib/queries/invocations";
import { centsToCredits } from "../money";

const FIVE_MINUTES = 5 * 60 * 1000;

// --- Types -------------------------------------------------------------------

export type ServiceStatus = "draft" | "published" | "disabled";

export interface ServiceListRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  service_type: ServiceType;
  price_credits: number;
  endpoint_url: string;
  method: ServiceMethod;
  status: ServiceStatus;
  updated_at: string;
}

export interface ServiceDetail {
  id: string;
  owner_id: string;
  slug: string;
  name: string;
  description: string;
  /** Null when the provider gave none. Never blank. */
  instructions: string | null;
  service_type: ServiceType;
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
  endpoint_url: string;
  method: ServiceMethod;
  price_credits: number;
  version: string;
  status: ServiceStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  created_by_user_id: string;
  /** Null when RLS hides the publisher's row. users_select_self lets a user
   * read only their own row until teammate visibility ships. */
  created_by: ServicePublisher | null;
  service_category_assignments: { category_slug: string }[];
}

export interface ServicePublisher {
  first_name: string | null;
  last_name: string | null;
  email: string;
}

/** One invocation made against the service. */
export interface ServiceRequestRow {
  id: string;
  price_credits: number;
  status: InvocationStatus;
  progress_percent: number | null;
  provider_status_code: number | null;
  provider_started_at: string | null;
  provider_completed_at: string | null;
}

// --- Query keys ----------------------------------------------------------------

export const servicesListQueryKey = ["services", "list"] as const;
export const serviceDetailQueryKey = (serviceId: string) =>
  ["services", serviceId, "detail"] as const;
export const serviceRequestsQueryKey = (serviceId: string, page: number) =>
  ["services", serviceId, "requests", page] as const;
export const slugAvailabilityQueryKey = (
  ownerId: string | undefined,
  slug: string,
) => ["services", "slug-check", ownerId, slug] as const;

// --- Fetchers ------------------------------------------------------------------

async function fetchServicesList(): Promise<ServiceListRow[]> {
  const supabase = browserClient();
  // Filtered to the user's owner: RLS also shows every owner's published
  // services, which belong in discovery, not in this list.
  const workspace = await fetchWorkspace();
  const { data, error } = await supabase
    .from("services")
    .select(
      "id, slug, name, service_type, description, price_credits, endpoint_url, method, status, updated_at",
    )
    .eq("owner_id", workspace.id)
    .order("updated_at", { ascending: false });

  if (error) throw error;
  return data;
}

async function fetchServiceDetail(serviceId: string): Promise<ServiceDetail> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("services")
    .select(
      `id, owner_id, slug, name, description, instructions, service_type, input_schema,
       output_schema, endpoint_url, method, price_credits, version, status,
       published_at, created_at, updated_at, created_by_user_id,
       created_by:users!services_created_by_user_id_fkey (
         first_name, last_name, email
       ),
       service_category_assignments ( category_slug )`,
    )
    .eq("id", serviceId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("Service not found");
  return data as unknown as ServiceDetail;
}

async function fetchServiceRequests(
  serviceId: string,
  page: number,
): Promise<RequestsPage<ServiceRequestRow>> {
  const supabase = browserClient();
  const [from, to] = pageRange(page);
  const { data, error } = await supabase
    .from("invocations")
    .select(
      `id, price_credits, status, progress_percent, provider_status_code,
       provider_started_at, provider_completed_at`,
    )
    .eq("service_id", serviceId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);

  if (error) throw error;
  return toRequestsPage(data as ServiceRequestRow[]);
}

// --- Queries ---------------------------------------------------------------

/**
 * Long staleTime and a long refetchInterval: services rarely change from
 * inside this tab (mutations below invalidate explicitly), but they can also
 * change out-of-band via `varis publish` from the CLI, so a slow background
 * poll keeps the table honest without hammering the DB.
 */
export function servicesListQuery() {
  return useQuery({
    queryKey: servicesListQueryKey,
    queryFn: fetchServicesList,
    staleTime: FIVE_MINUTES,
    refetchInterval: FIVE_MINUTES,
  });
}

/** Metadata rarely changes, so this refetches sparingly; mutations patch or invalidate the cache directly. */
export function serviceDetailQuery(serviceId: string) {
  return useQuery({
    queryKey: serviceDetailQueryKey(serviceId),
    queryFn: () => fetchServiceDetail(serviceId),
    staleTime: FIVE_MINUTES,
    gcTime: FIVE_MINUTES,
  });
}

/** Polls while on screen; see REQUESTS_QUERY_OPTIONS for the timings. */
export function serviceRequestsQuery(serviceId: string, page: number) {
  return useQuery({
    queryKey: serviceRequestsQueryKey(serviceId, page),
    queryFn: () => fetchServiceRequests(serviceId, page),
    ...REQUESTS_QUERY_OPTIONS,
  });
}

/**
 * Slug uniqueness is scoped to owner_id, and RLS already limits a select on
 * `services` to the caller's own owner — so this check can only ever see the
 * caller's own rows, which is exactly the scope the uniqueness constraint
 * cares about.
 */
export function useCheckSlugAvailable(
  ownerId: string | undefined,
  slug: string,
  excludeServiceId?: string | null,
) {
  const validFormat = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug);

  return useQuery({
    queryKey: slugAvailabilityQueryKey(ownerId, slug),
    queryFn: async () => {
      const supabase = browserClient();
      const { data, error } = await supabase
        .from("services")
        .select("id")
        .eq("owner_id", ownerId!)
        .eq("slug", slug)
        .maybeSingle();

      if (error) throw error;
      return !data || data.id === excludeServiceId;
    },
    enabled: !!ownerId && validFormat,
    staleTime: 0,
    gcTime: 30 * 1000,
  });
}

// --- Mutations -----------------------------------------------------------------
//
// These go straight through the browser client, same rationale as agents:
// insert/update/delete on `services` and `service_category_assignments` are
// already scoped to `authenticated` + `is_member(owner_id)` by RLS. The insert
// omits created_by_user_id: the column defaults to auth.uid() and RLS rejects
// any other value. Only the final publish (below) needs the server action,
// because publish_service is granted to service_role only.

export interface CreateDraftServiceInput {
  ownerId: string;
  name: string;
  slug: string;
  description?: string;
  instructions?: string;
  serviceType: ServiceType;
  endpointUrl: string;
  method: ServiceMethod;
  priceCents: number;
  categorySlugs: string[];
  /** Whatever the user has already sketched out before the draft existed —
   * defaults to an empty object schema so nothing is lost. */
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}

export function useCreateDraftService() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateDraftServiceInput) => {
      const supabase = browserClient();

      const { data, error } = await supabase
        .from("services")
        .insert({
          owner_id: input.ownerId,
          name: input.name,
          slug: input.slug,
          description: input.description ?? "",
          // The column holds null for none, never a blank string.
          instructions: input.instructions?.trim() || null,
          service_type: input.serviceType,
          endpoint_url: input.endpointUrl,
          method: input.method,
          price_credits: centsToCredits(input.priceCents),
          input_schema: input.inputSchema ?? EMPTY_OBJECT_SCHEMA,
          output_schema: input.outputSchema ?? EMPTY_OBJECT_SCHEMA,
          status: "draft",
        })
        .select("id")
        .single();

      if (error) throw error;

      if (input.categorySlugs.length > 0) {
        const { error: categoriesError } = await supabase
          .from("service_category_assignments")
          .insert(
            input.categorySlugs.map((slug) => ({
              service_id: data.id,
              category_slug: slug,
            })),
          );
        if (categoriesError) throw categoriesError;
      }

      return { serviceId: data.id as string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: servicesListQueryKey });
    },
  });
}

export interface UpdateServicePatch {
  name?: string;
  slug?: string;
  description?: string;
  /** Blank removes them. */
  instructions?: string;
  serviceType?: ServiceType;
  endpointUrl?: string;
  method?: ServiceMethod;
  priceCents?: number;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}

/** Never touches `status` — draft stays draft until the explicit publish action. */
export function useUpdateService(serviceId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (patch: UpdateServicePatch) => {
      if (!serviceId) throw new Error("No draft to update yet.");

      const supabase = browserClient();
      const { error } = await supabase
        .from("services")
        .update({
          ...(patch.name !== undefined && { name: patch.name }),
          ...(patch.slug !== undefined && { slug: patch.slug }),
          ...(patch.description !== undefined && {
            description: patch.description,
          }),
          ...(patch.instructions !== undefined && {
            instructions: patch.instructions.trim() || null,
          }),
          ...(patch.serviceType !== undefined && {
            service_type: patch.serviceType,
          }),
          ...(patch.endpointUrl !== undefined && {
            endpoint_url: patch.endpointUrl,
          }),
          ...(patch.method !== undefined && { method: patch.method }),
          ...(patch.priceCents !== undefined && {
            price_credits: centsToCredits(patch.priceCents),
          }),
          ...(patch.inputSchema !== undefined && {
            input_schema: patch.inputSchema,
          }),
          ...(patch.outputSchema !== undefined && {
            output_schema: patch.outputSchema,
          }),
        })
        .eq("id", serviceId);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: serviceDetailQueryKey(serviceId!),
      });
    },
  });
}

/** Delete-then-insert reconciliation, same shape as useUpdateAgentCategories. */
export function useUpdateServiceCategories(serviceId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (categorySlugs: string[]) => {
      if (!serviceId) throw new Error("No draft to update yet.");

      const supabase = browserClient();

      const { error: deleteError } = await supabase
        .from("service_category_assignments")
        .delete()
        .eq("service_id", serviceId);
      if (deleteError) throw deleteError;

      if (categorySlugs.length > 0) {
        const { error: insertError } = await supabase
          .from("service_category_assignments")
          .insert(
            categorySlugs.map((slug) => ({
              service_id: serviceId,
              category_slug: slug,
            })),
          );
        if (insertError) throw insertError;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: serviceDetailQueryKey(serviceId!),
      });
    },
  });
}

export function useDeleteDraftService() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (serviceId: string) => {
      const supabase = browserClient();
      const { error } = await supabase
        .from("services")
        .delete()
        .eq("id", serviceId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: servicesListQueryKey });
    },
  });
}

export function usePublishDraftService() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: PublishServiceInput) => {
      const result = await publishServiceAction(input);
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: servicesListQueryKey });
      queryClient.invalidateQueries({
        queryKey: serviceDetailQueryKey(result.serviceId),
      });
    },
  });
}

/** Flips status between published and disabled. Draft → published goes through
 * publish_service instead (see usePublishDraftService), since that path also
 * validates and hashes the content; this one only ever toggles a live service. */
export function useUpdateServiceStatus(serviceId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      status: Extract<ServiceStatus, "published" | "disabled">,
    ) => {
      const supabase = browserClient();
      const { error } = await supabase
        .from("services")
        .update({ status })
        .eq("id", serviceId);

      if (error) throw error;
      return status;
    },
    onSuccess: (status) => {
      queryClient.setQueryData(
        serviceDetailQueryKey(serviceId),
        (prev: ServiceDetail | undefined) => prev ? { ...prev, status } : prev,
      );
      queryClient.invalidateQueries({ queryKey: servicesListQueryKey });
    },
  });
}
