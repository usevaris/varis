import { beforeAll, describe, expect, it } from "vitest";
import {
  decryptOutput,
  encryptOutput,
  MAX_STORED_OUTPUT_BYTES,
} from "./output-encryption";

const TEST_KEY = Buffer.alloc(32, 1).toString("base64");

beforeAll(() => {
  process.env.INVOCATION_DATA_KEY_V1 = TEST_KEY;
});

describe("output encryption", () => {
  it("round-trips an output", () => {
    const output = { temp_c: 31, notes: ["é", null, { nested: true }] };

    const encrypted = encryptOutput(output)!;

    expect(encrypted.keyVersion).toBe(1);
    expect(encrypted.ciphertext).not.toContain("temp_c");
    expect(decryptOutput(encrypted.ciphertext, encrypted.keyVersion))
      .toEqual(output);
  });

  it("uses a fresh IV, so the same output encrypts differently", () => {
    expect(encryptOutput({ a: 1 })!.ciphertext)
      .not.toBe(encryptOutput({ a: 1 })!.ciphertext);
  });

  it("throws on a tampered ciphertext", () => {
    const { ciphertext, keyVersion } = encryptOutput({ a: 1 })!;
    const bytes = Buffer.from(ciphertext, "base64");
    bytes[bytes.length - 1] ^= 1;

    expect(() => decryptOutput(bytes.toString("base64"), keyVersion)).toThrow();
  });

  it("throws under a different secret", () => {
    const { ciphertext, keyVersion } = encryptOutput({ a: 1 })!;
    process.env.INVOCATION_DATA_KEY_V1 = Buffer.alloc(32, 2).toString("base64");
    try {
      expect(() => decryptOutput(ciphertext, keyVersion)).toThrow();
    } finally {
      process.env.INVOCATION_DATA_KEY_V1 = TEST_KEY;
    }
  });

  it("throws on a key version that isn't configured", () => {
    const { ciphertext } = encryptOutput({ a: 1 })!;
    expect(() => decryptOutput(ciphertext, 2)).toThrow(/V2 is not set/);
  });

  it("encrypts under the newest version and still reads the older one", () => {
    const before = encryptOutput({ a: 1 })!;
    process.env.INVOCATION_DATA_KEY_V2 = Buffer.alloc(32, 3).toString("base64");
    try {
      const after = encryptOutput({ b: 2 })!;

      expect(before.keyVersion).toBe(1);
      expect(after.keyVersion).toBe(2);
      expect(decryptOutput(before.ciphertext, before.keyVersion)).toEqual({ a: 1 });
      expect(decryptOutput(after.ciphertext, after.keyVersion)).toEqual({ b: 2 });
    } finally {
      delete process.env.INVOCATION_DATA_KEY_V2;
    }
  });

  it("doesn't store an output larger than 4 MB of JSON", () => {
    // JSON adds the two quotes, so this is one byte over.
    const justOver = "x".repeat(MAX_STORED_OUTPUT_BYTES - 1);
    const justUnder = "x".repeat(MAX_STORED_OUTPUT_BYTES - 2);

    expect(encryptOutput(justOver)).toBeNull();
    expect(encryptOutput(justUnder)).not.toBeNull();
  });
});
