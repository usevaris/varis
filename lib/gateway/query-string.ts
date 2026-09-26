// Turns a GET service's validated input into the query string the gateway
// sends. The SDK documents the same encoding for providers.
//
// Deterministic on purpose: the gateway signs the exact path and query it
// sends, so the same input must always produce the same bytes.
//
//   - Keys in code-unit order (plain `<`, not localeCompare, which varies by
//     runtime locale).
//   - An array repeats its key once per item, in array order.
//   - Numbers and booleans become their String() form. The provider receives
//     strings and parses them.
//   - undefined and null are left out. An empty array sends nothing, so the
//     provider cannot tell it from an absent field.
//   - Keys and values are serialized by URLSearchParams, the
//     application/x-www-form-urlencoded format: a space is +, and everything
//     but letters, digits, and *-._ is percent-encoded. Frameworks that
//     normalize the query, such as Next.js in request.url, re-serialize it in
//     this same format, and this format survives that round trip unchanged. So
//     the provider sees the bytes that were signed whether its framework
//     passes the raw query through or normalizes it. %20 does not survive:
//     Next.js turns it into +.
//   - Only keys declared in the input schema's properties are sent. The
//     publish-time flat check covers declared keys only, so an undeclared one
//     could be anything.

type Scalar = string | number | boolean;

function isScalar(value: unknown): value is Scalar {
  return typeof value === "string" || typeof value === "number" ||
    typeof value === "boolean";
}

/**
 * Returns "" for no parameters, otherwise a string starting with "?".
 *
 * Throws on a nested value under a declared key. Publish rejects schemas that
 * allow one, so reaching it means a service slipped past that check, and
 * encoding it silently would send the provider something it never declared.
 */
export function toQueryString(
  input: unknown,
  inputSchema: unknown,
): string {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return "";
  }

  const declared = new Set(
    Object.keys(
      ((inputSchema as { properties?: Record<string, unknown> } | null)
        ?.properties) ?? {},
    ),
  );

  const values = input as Record<string, unknown>;
  const keys = Object.keys(values)
    .filter((key) => declared.has(key))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const params = new URLSearchParams();
  for (const key of keys) {
    const value = values[key];
    if (value === undefined || value === null) continue;

    const items = Array.isArray(value) ? value : [value];
    for (const item of items) {
      if (item === undefined || item === null) continue;
      if (!isScalar(item)) {
        throw new Error(`input field "${key}" is not flat`);
      }
      params.append(key, String(item));
    }
  }

  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}
