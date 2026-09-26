import { describe, expect, it } from "vitest";
import { flatInputProblems, isServiceMethod } from "@/lib/schema/flat-input";

function withProperties(properties: Record<string, unknown>) {
  return { type: "object", properties };
}

describe("flatInputProblems", () => {
  it("accepts scalar fields", () => {
    expect(
      flatInputProblems(
        withProperties({
          city: { type: "string" },
          days: { type: "integer" },
          lat: { type: "number" },
          metric: { type: "boolean" },
        }),
      ),
    ).toEqual([]);
  });

  it("accepts literal unions written as enum, const, anyOf, and oneOf", () => {
    expect(
      flatInputProblems(
        withProperties({
          units: { enum: ["metric", "imperial"] },
          version: { const: 2 },
          mode: { anyOf: [{ const: "fast" }, { const: "slow" }] },
          id: { oneOf: [{ type: "string" }, { type: "integer" }] },
        }),
      ),
    ).toEqual([]);
  });

  it("accepts arrays of scalars", () => {
    expect(
      flatInputProblems(
        withProperties({
          tags: { type: "array", items: { type: "string" } },
          sizes: { type: "array", items: { enum: ["s", "m", "l"] } },
        }),
      ),
    ).toEqual([]);
  });

  it("accepts an object with no properties", () => {
    expect(flatInputProblems({ type: "object" })).toEqual([]);
  });

  it("rejects a nested object and names the field", () => {
    const problems = flatInputProblems(
      withProperties({
        city: { type: "string" },
        address: { type: "object", properties: { zip: { type: "string" } } },
      }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0].path).toBe("/properties/address");
  });

  it("rejects an array of objects", () => {
    const problems = flatInputProblems(
      withProperties({
        points: { type: "array", items: { type: "object" } },
      }),
    );
    expect(problems.map((p) => p.path)).toEqual(["/properties/points"]);
  });

  it("rejects a tuple array", () => {
    const problems = flatInputProblems(
      withProperties({
        pair: { type: "array", items: [{ type: "string" }, { type: "number" }] },
      }),
    );
    expect(problems.map((p) => p.path)).toEqual(["/properties/pair"]);
  });

  it("rejects null, because a query string cannot express it", () => {
    const problems = flatInputProblems(
      withProperties({
        note: { anyOf: [{ type: "string" }, { type: "null" }] },
      }),
    );
    expect(problems.map((p) => p.path)).toEqual(["/properties/note"]);
  });

  it("rejects a union that contains an object", () => {
    const problems = flatInputProblems(
      withProperties({
        filter: { anyOf: [{ type: "string" }, { type: "object" }] },
      }),
    );
    expect(problems.map((p) => p.path)).toEqual(["/properties/filter"]);
  });

  it("rejects a $ref, which it cannot see through", () => {
    const problems = flatInputProblems(
      withProperties({ city: { $ref: "#/$defs/City" } }),
    );
    expect(problems.map((p) => p.path)).toEqual(["/properties/city"]);
  });

  it("rejects a root that is not an object", () => {
    expect(flatInputProblems({ type: "array", items: { type: "string" } }))
      .toHaveLength(1);
    expect(flatInputProblems("nope")).toHaveLength(1);
  });

  it("rejects root composition keywords", () => {
    const problems = flatInputProblems({
      type: "object",
      properties: { a: { type: "string" } },
      anyOf: [{ required: ["a"] }],
    });
    expect(problems.map((p) => p.path)).toEqual(["/anyOf"]);
  });

  it("allows boolean additionalProperties but not a schema", () => {
    expect(flatInputProblems({ type: "object", additionalProperties: false }))
      .toEqual([]);
    expect(flatInputProblems({ type: "object", additionalProperties: true }))
      .toEqual([]);
    expect(
      flatInputProblems({
        type: "object",
        additionalProperties: { type: "object" },
      }).map((p) => p.path),
    ).toEqual(["/additionalProperties"]);
  });
});

describe("isServiceMethod", () => {
  it("accepts GET and POST only, case-sensitive", () => {
    expect(isServiceMethod("GET")).toBe(true);
    expect(isServiceMethod("POST")).toBe(true);
    expect(isServiceMethod("get")).toBe(false);
    expect(isServiceMethod("PUT")).toBe(false);
    expect(isServiceMethod(undefined)).toBe(false);
  });
});
