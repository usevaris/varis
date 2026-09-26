import { useQuery } from "@tanstack/react-query";

// --- Types -------------------------------------------------------------------

export interface SigningKey {
  kid: string;
  alg: string;
  public_key_pem: string;
}

// --- Query keys ----------------------------------------------------------------

export const signingKeysQueryKey = ["signing-keys"] as const;

// --- Fetchers ------------------------------------------------------------------

async function fetchSigningKeys(): Promise<SigningKey[]> {
  // Same public endpoint providers use to verify signatures — reading it here
  // keeps the dashboard showing exactly what's published, nothing more.
  const response = await fetch("/.well-known/varis-signing-keys");
  if (!response.ok) throw new Error("Could not load the signing key.");

  const data = await response.json();
  return data.keys;
}

// --- Queries -------------------------------------------------------------------

/** The signing key only changes on a manual rotation, so this is safe to cache indefinitely. */
export function signingKeysQuery() {
  return useQuery({
    queryKey: signingKeysQueryKey,
    queryFn: fetchSigningKeys,
    staleTime: Infinity,
  });
}
