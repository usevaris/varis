import { OAUTH_ISSUER } from "@/lib/constants";

// The authorisation response: where the user's browser goes back to the
// client, from the authorisation endpoint (errors) or the consent screen
// (a code, or access_denied).
//
// Always to a redirect URI already matched against the client's metadata, and
// always with iss (RFC 9207), so a client using several authorisation servers
// can tell which one answered. ChatGPT requires it.

export type AuthorisationResponse =
  | { code: string }
  | { error: string; errorDescription?: string };

export function authorisationResponseUrl(
  redirectUri: string,
  response: AuthorisationResponse,
  state: string | null,
): string {
  const url = new URL(redirectUri);
  if ("code" in response) {
    url.searchParams.set("code", response.code);
  } else {
    url.searchParams.set("error", response.error);
    if (response.errorDescription) {
      url.searchParams.set("error_description", response.errorDescription);
    }
  }
  if (state !== null) url.searchParams.set("state", state);
  url.searchParams.set("iss", OAUTH_ISSUER);
  return url.toString();
}
