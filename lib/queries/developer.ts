import { browserClient } from "@/lib/supabase/client";
import { useQuery } from "@tanstack/react-query";

const FIVE_MINUTES = 5 * 60 * 1000;

// --- Types -------------------------------------------------------------------

export interface DeveloperKeyRow {
  id: string;
  name: string;
  display_prefix: string;
  scopes: string[];
  created_by_user_id: string;
  revoked_at: string | null;
  created_at: string;
}

export interface SigningKey {
  kid: string;
  alg: string;
  public_key_pem: string;
}

// --- Query keys ----------------------------------------------------------------

export const developerKeysListQueryKey = ["developer-keys", "list"] as const;
export const signingKeysQueryKey = ["signing-keys"] as const;

// --- Fetchers ------------------------------------------------------------------

async function fetchDeveloperKeys(): Promise<DeveloperKeyRow[]> {
  const supabase = browserClient();
  const { data, error } = await supabase
    .from("developer_keys")
    .select(
      "id, name, display_prefix, scopes, created_by_user_id, revoked_at, created_at",
    ).is("revoked_at", null)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data;
}

async function fetchSigningKeys(): Promise<SigningKey[]> {
  // Same public endpoint providers use to verify signatures — reading it here
  // keeps the dashboard showing exactly what's published, nothing more.
  const response = await fetch("/api/v1/.well-known/varis-signing-keys");
  if (!response.ok) throw new Error("Could not load the signing key.");

  const data = await response.json();
  return data.keys;
}

// --- Queries -------------------------------------------------------------------

/** Long staleTime: minting a key invalidates this explicitly. */
export function developerKeysListQuery() {
  return useQuery({
    queryKey: developerKeysListQueryKey,
    queryFn: fetchDeveloperKeys,
    staleTime: FIVE_MINUTES,
  });
}

/** The signing key only changes on a manual rotation, so this is safe to cache indefinitely. */
export function signingKeysQuery() {
  return useQuery({
    queryKey: signingKeysQueryKey,
    queryFn: fetchSigningKeys,
    staleTime: Infinity,
  });
}
