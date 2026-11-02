import { createPublicKey, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

// Env before the module under test reads it.
const { publicKeyPem } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require("node:crypto");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  process.env.VARIS_SIGNING_PRIVATE_KEY = Buffer.from(
    privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }) as string,
  };
});

import {
  type SignedRequest,
  signedString,
  signRequest,
} from "@/lib/crypto/signing";

/** What a provider does: rebuild the string from what it received. */
function verifies(
  headers: ReturnType<typeof signRequest>,
  received: SignedRequest,
) {
  return verify(
    null,
    Buffer.from(signedString(headers["X-Varis-Timestamp"], received)),
    createPublicKey(publicKeyPem),
    Buffer.from(headers["X-Varis-Signature"], "base64"),
  );
}

const get: SignedRequest = {
  invocationId: "var_invk_00000000000001",
  method: "GET",
  pathAndQuery: "/v1/weather?city=Lagos&units=metric",
  rawBody: "",
};

const post: SignedRequest = {
  invocationId: "var_invk_00000000000001",
  method: "POST",
  pathAndQuery: "/v1/weather",
  rawBody: '{"city":"Lagos"}',
};

describe("signedString", () => {
  it("joins timestamp, invocation ID, method, path and query, and body with dots", () => {
    expect(signedString("1700000000", get)).toBe(
      "1700000000.var_invk_00000000000001.GET./v1/weather?city=Lagos&units=metric.",
    );
    expect(signedString("1700000000", post)).toBe(
      '1700000000.var_invk_00000000000001.POST./v1/weather.{"city":"Lagos"}',
    );
  });
});

describe("signRequest", () => {
  it("verifies a GET and a POST as sent", () => {
    expect(verifies(signRequest(get), get)).toBe(true);
    expect(verifies(signRequest(post), post)).toBe(true);
  });

  it("fails when a replayed GET has a changed query", () => {
    const headers = signRequest(get);
    expect(
      verifies(headers, {
        ...get,
        pathAndQuery: "/v1/weather?city=Abuja&units=metric",
      }),
    ).toBe(false);
  });

  it("fails when a request is replayed to another path", () => {
    const headers = signRequest(post);
    expect(verifies(headers, { ...post, pathAndQuery: "/v1/admin" })).toBe(
      false,
    );
  });

  it("fails when the method is changed", () => {
    const headers = signRequest(post);
    expect(verifies(headers, { ...post, method: "GET" })).toBe(false);
  });

  it("fails when the request is passed off as another invocation's", () => {
    const headers = signRequest(post);
    expect(
      verifies(headers, { ...post, invocationId: "var_invk_00000000000002" }),
    ).toBe(false);
  });

  it("fails when the body is changed", () => {
    const headers = signRequest(post);
    expect(verifies(headers, { ...post, rawBody: '{"city":"Abuja"}' })).toBe(
      false,
    );
  });
});
