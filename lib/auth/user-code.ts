// The user code a developer types to approve `varis login`.
//
// Stored normalised: eight characters from RFC 8628's base-20 alphabet,
// uppercase, no dash. Displayed as WDJB-MJHT. RFC 8628 section 6.1 says to
// compare case-insensitively and ignore the punctuation added for reading, so
// "wdjb mjht" and "WDJB-MJHT" find the same request.

const USER_CODE_PATTERN = /^[BCDFGHJKLMNPQRSTVWXZ]{8}$/;

/** The stored form of what someone typed, or null if it cannot be a code. */
export function normaliseUserCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z]/g, "");
  return USER_CODE_PATTERN.test(code) ? code : null;
}

/** WDJBMJHT becomes WDJB-MJHT. The dash is for reading, never stored. */
export function formatUserCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
