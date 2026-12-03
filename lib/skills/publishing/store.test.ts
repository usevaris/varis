import { describe, expect, it } from "vitest";
import { storageKey, versionStoragePrefix } from "./store";

const PREFIX = versionStoragePrefix("var_skll_gRte65gstYebbf", "a".repeat(64), "frontend-design");

describe("versionStoragePrefix", () => {
  it("is <skill>/versions/<bundle hash>/<name>/", () => {
    expect(PREFIX).toBe(`var_skll_gRte65gstYebbf/versions/${"a".repeat(64)}/frontend-design/`);
  });
});

describe("storageKey", () => {
  it("keeps an ordinary path as it is", () => {
    expect(storageKey(PREFIX, "scripts/build (1).sh")).toBe(`${PREFIX}scripts/build (1).sh`);
  });

  it("encodes characters Storage refuses, and the escape character itself", () => {
    expect(storageKey(PREFIX, "notes#1.md")).toBe(`${PREFIX}notes!231.md`);
    expect(storageKey(PREFIX, "café.md")).toBe(`${PREFIX}caf!C3!A9.md`);
    expect(storageKey(PREFIX, "wow!.md")).toBe(`${PREFIX}wow!21.md`);
  });

  it("gives every path a key of its own", () => {
    expect(storageKey(PREFIX, "a!23")).not.toBe(storageKey(PREFIX, "a#"));
  });

  it("only produces characters Storage accepts", () => {
    const key = storageKey(PREFIX, "ü~[x]{y}%z^`|\\<>\"#.md");
    expect(key).toMatch(/^[A-Za-z0-9_/!.*'() &$=@;:+,?-]*$/);
  });
});
