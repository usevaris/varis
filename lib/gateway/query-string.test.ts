import { describe, expect, it } from "vitest";
import { toQueryString } from "@/lib/gateway/query-string";

const schema = (...keys: string[]) => ({
  type: "object",
  properties: Object.fromEntries(keys.map((k) => [k, { type: "string" }])),
});

describe("toQueryString", () => {
  it("sorts keys and stringifies scalars", () => {
    expect(
      toQueryString(
        { units: "metric", days: 3, city: "Lagos", hourly: false },
        schema("units", "days", "city", "hourly"),
      ),
    ).toBe("?city=Lagos&days=3&hourly=false&units=metric");
  });

  it("repeats the key for each array item, in array order", () => {
    expect(
      toQueryString({ tag: ["b", "a"], id: 1 }, schema("tag", "id")),
    ).toBe("?id=1&tag=b&tag=a");
  });

  it("form-encodes: spaces as +, reserved characters escaped", () => {
    expect(
      toQueryString({ q: "rain & sun=wet? 50%+" }, schema("q")),
    ).toBe("?q=rain+%26+sun%3Dwet%3F+50%25%2B");
  });

  // Next.js re-serializes request.url through URLSearchParams. The gateway's
  // output must come back unchanged, or the provider verifies different bytes.
  it("survives a URLSearchParams parse and re-serialize unchanged", () => {
    const query = toQueryString(
      { q: "a b&c=d/é ~*'()!", tag: ["x y", "z"] },
      schema("q", "tag"),
    );
    expect(`?${new URLSearchParams(query).toString()}`).toBe(query);
  });

  it("sorts by code unit, so uppercase comes before lowercase", () => {
    expect(toQueryString({ b: "1", B: "2", a: "3" }, schema("b", "B", "a")))
      .toBe("?B=2&a=3&b=1");
  });

  it("drops keys the schema does not declare", () => {
    expect(
      toQueryString({ city: "Lagos", extra: { nested: true } }, schema("city")),
    ).toBe("?city=Lagos");
  });

  it("leaves out null, undefined, and empty arrays", () => {
    expect(
      toQueryString(
        { a: null, b: undefined, c: [], d: "x" },
        schema("a", "b", "c", "d"),
      ),
    ).toBe("?d=x");
  });

  it("returns an empty string when nothing is sent", () => {
    expect(toQueryString({}, schema("a"))).toBe("");
    expect(toQueryString({ a: "1" }, { type: "object" })).toBe("");
  });

  it("is the same for the same input regardless of key insertion order", () => {
    const s = schema("x", "y", "z");
    expect(toQueryString({ z: 1, y: 2, x: 3 }, s)).toBe(
      toQueryString({ x: 3, y: 2, z: 1 }, s),
    );
  });

  it("throws on a nested value under a declared key", () => {
    expect(() => toQueryString({ a: { b: 1 } }, schema("a"))).toThrow(/flat/);
    expect(() => toQueryString({ a: [{ b: 1 }] }, schema("a"))).toThrow(/flat/);
  });
});
