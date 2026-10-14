import "server-only";
import {
  isPrivateAddress,
  type Lookup,
  resolvesToPublicAddress,
} from "@/lib/gateway/endpoint-address";

// Who the OAuth client is: Client ID Metadata Documents (CIMD).
//
// A client_id is an HTTPS URL, and the JSON at that URL is the client's
// business card: its name and the redirect URIs it may use. Varis fetches it
// during authorisation and keeps no client database. The card is
// self-written, so anyone can call themselves "Claude"; the consent screen
// shows the client_id's host, which is the part that can't be faked.
//
// The fetch is a request to a URL a stranger chose, so it is guarded like the
// gateway's provider calls (lib/gateway/endpoint-address.ts): HTTPS only, no
// private addresses, no redirects, a 5-second timeout, and a 10 KB cap.

export const CIMD_TIMEOUT_MS = 5_000;
export const CIMD_MAX_BYTES = 10 * 1024;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type ClientMetadata = {
  clientId: string;
  clientName: string;
  redirectUris: string[];
};

export type ClientMetadataResult =
  | { ok: true; metadata: ClientMetadata }
  | { ok: false; error: string };

type Dependencies = {
  fetch?: typeof fetch;
  lookup?: Lookup;
};

/**
 * Fetches and checks a client's metadata document. Never throws; a failure
 * says what was wrong, for the error page the authorisation endpoint shows.
 */
export async function fetchClientMetadata(
  clientId: string,
  deps: Dependencies = {},
): Promise<ClientMetadataResult> {
  const fail = (error: string): ClientMetadataResult => ({ ok: false, error });

  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return fail("client_id is not a URL.");
  }
  // The spec: https, with a path component. No credentials or fragment, which
  // would make "the URL the document must name" ambiguous.
  if (url.protocol !== "https:") return fail("client_id must be an https URL.");
  if (url.pathname === "/" || url.pathname === "") {
    return fail("client_id must have a path.");
  }
  if (url.username || url.password || url.hash) {
    return fail("client_id must not carry credentials or a fragment.");
  }

  if (isPrivateAddress(url.hostname)) {
    return fail("client_id points at a private address.");
  }
  if (!(await resolvesToPublicAddress(url.hostname, deps.lookup))) {
    return fail("client_id does not resolve to a public address.");
  }

  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(CIMD_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return fail("The client's metadata document could not be fetched.");
  }

  if (response.status >= 300 && response.status < 400) {
    return fail("The client's metadata document redirects. Redirects are not followed.");
  }
  if (!response.ok) {
    return fail(`The client's metadata document answered ${response.status}.`);
  }

  const text = await readCapped(response, CIMD_MAX_BYTES);
  if (text === null) return fail("The client's metadata document is over 10 KB.");

  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return fail("The client's metadata document is not JSON.");
  }
  if (typeof document !== "object" || document === null || Array.isArray(document)) {
    return fail("The client's metadata document is not a JSON object.");
  }
  const d = document as Record<string, unknown>;

  // Exactly, character for character. A document that names another URL is
  // someone else's card.
  if (d.client_id !== clientId) {
    return fail("The metadata document's client_id does not match its URL.");
  }
  if (typeof d.client_name !== "string" || d.client_name.trim() === "") {
    return fail("The metadata document has no client_name.");
  }
  if (
    !Array.isArray(d.redirect_uris) || d.redirect_uris.length === 0 ||
    !d.redirect_uris.every((u) => typeof u === "string")
  ) {
    return fail("The metadata document has no redirect_uris.");
  }
  // Varis's token endpoint takes public clients only.
  if (
    d.token_endpoint_auth_method !== undefined &&
    d.token_endpoint_auth_method !== "none"
  ) {
    return fail("Only clients with token_endpoint_auth_method \"none\" are supported.");
  }

  return {
    ok: true,
    metadata: {
      clientId,
      clientName: d.client_name.trim().slice(0, 128),
      redirectUris: d.redirect_uris as string[],
    },
  };
}

/** The body as text, or null past maxBytes. Stops reading at the cap. */
async function readCapped(response: Response, maxBytes: number): Promise<string | null> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname);
}

/**
 * Is a requested redirect URI one the client registered?
 *
 * Exact string match, except loopback: for http on localhost, 127.0.0.1, or
 * [::1], the port is ignored, because a native client picks a free port at run
 * time (RFC 8252 section 7.3). Scheme, host, path, and query must still match.
 *
 * The requested URI must itself be https, or http on loopback, and carry no
 * fragment. Anything else is refused even if registered.
 */
export function matchRedirectUri(
  requested: string,
  registered: readonly string[],
): boolean {
  let req: URL;
  try {
    req = new URL(requested);
  } catch {
    return false;
  }
  if (req.hash || requested.includes("#")) return false;
  const loopback = req.protocol === "http:" && isLoopbackHost(req.hostname);
  if (req.protocol !== "https:" && !loopback) return false;

  if (registered.includes(requested)) return true;
  if (!loopback) return false;

  return registered.some((candidate) => {
    let reg: URL;
    try {
      reg = new URL(candidate);
    } catch {
      return false;
    }
    return reg.protocol === "http:" &&
      reg.hostname === req.hostname &&
      reg.pathname === req.pathname &&
      reg.search === req.search &&
      !reg.username && !reg.password && !reg.hash;
  });
}

/**
 * True when every registered redirect is a loopback address: only programs on
 * the user's own machine can receive the code, and any of them could be
 * claiming this client's name.
 */
export function isLoopbackOnly(registered: readonly string[]): boolean {
  return registered.every((uri) => {
    try {
      return isLoopbackHost(new URL(uri).hostname);
    } catch {
      return false;
    }
  });
}
