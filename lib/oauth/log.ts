// One log line per OAuth request (caveat 15 in .docs/oauth-plan.md): path,
// grant type where there is one, status, and a short reason on failure.
// Connecting from Claude is debugged from these lines.
//
// Never pass a code, token, verifier, or state here. The fields are fixed so
// one can't slip in.

export function logOAuthRequest(line: {
  path: string;
  status: number;
  grantType?: string;
  /** A fixed, secret-free label such as "invalid_redirect_uri". */
  reason?: string;
}): void {
  console.info("[oauth]", JSON.stringify(line));
}
