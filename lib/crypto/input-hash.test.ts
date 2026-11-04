import { beforeAll, describe, expect, it } from "vitest";
import { hashInput, inputMatchesHash, toCanonicalJson } from "./input-hash";

const TEST_KEY = Buffer.alloc(32, 1).toString("base64");

beforeAll(() => {
  process.env.INVOCATION_DATA_KEY_V1 = TEST_KEY;
});

describe("toCanonicalJson", () => {
  it("sorts keys at every level and keeps array order", () => {
    expect(toCanonicalJson({ b: [3, { z: 1, a: 2 }], a: { y: null, x: "é" } }))
      .toBe('{"a":{"x":"é","y":null},"b":[3,{"a":2,"z":1}]}');
  });

  it("drops undefined members as JSON.stringify does", () => {
    expect(toCanonicalJson({ a: undefined, b: 1, c: [undefined] }))
      .toBe('{"b":1,"c":[null]}');
  });
});

describe("hashInput", () => {
  it("is 64 hex characters", () => {
    expect(hashInput({ city: "Lagos" })).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ignores key order", () => {
    expect(hashInput({ a: 1, b: { c: 2, d: 3 } }))
      .toBe(hashInput({ b: { d: 3, c: 2 }, a: 1 }));
  });

  it("changes with any value", () => {
    const base = hashInput({ a: 1, b: [1, 2] });
    expect(hashInput({ a: 2, b: [1, 2] })).not.toBe(base);
    expect(hashInput({ a: 1, b: [2, 1] })).not.toBe(base);
    expect(hashInput({ a: "1", b: [1, 2] })).not.toBe(base);
  });

  it("hashes a missing input the same as {}, and null as itself", () => {
    expect(hashInput(undefined)).toBe(hashInput({}));
    expect(hashInput(null)).not.toBe(hashInput({}));
  });

  it("depends on the key", () => {
    const withTestKey = hashInput({ a: 1 });
    process.env.INVOCATION_DATA_KEY_V1 = Buffer.alloc(32, 2).toString("base64");
    try {
      expect(hashInput({ a: 1 })).not.toBe(withTestKey);
    } finally {
      process.env.INVOCATION_DATA_KEY_V1 = TEST_KEY;
    }
  });

  it("matches a fingerprint written under an older key version", () => {
    const beforeRotation = hashInput({ a: 1 });
    process.env.INVOCATION_DATA_KEY_V2 = Buffer.alloc(32, 3).toString("base64");
    try {
      expect(hashInput({ a: 1 })).not.toBe(beforeRotation);
      expect(inputMatchesHash({ a: 1 }, beforeRotation)).toBe(true);
      expect(inputMatchesHash({ a: 2 }, beforeRotation)).toBe(false);
    } finally {
      delete process.env.INVOCATION_DATA_KEY_V2;
    }
  });
});
