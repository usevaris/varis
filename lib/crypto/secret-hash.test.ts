import { describe, expect, it } from "vitest";
import { hashSecret } from "./secret-hash";

describe("hashSecret", () => {
  it("matches private.hash_secret: SHA-256 hex of the whole token", () => {
    // select private.hash_secret('var_nt_test')
    expect(hashSecret("var_nt_test")).toBe(
      "a01c23d292b88908004373fa9ecc8f94be044dc69964e3f8c4a4e215ef79cd51",
    );
  });
});
