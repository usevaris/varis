import { describe, expect, it } from "vitest";
import { classifyUpdateTier, SUCCESSOR_SIMILARITY, similarity } from "./updates";

describe("similarity", () => {
  it("weights shared content by bytes, whatever the paths", () => {
    const old = [{ hash: "s", size: 100 }, { hash: "x", size: 300 }];
    const renamed = [{ hash: "s", size: 100 }, { hash: "x", size: 300 }];
    expect(similarity(renamed, old)).toBe(1);
  });

  it("divides by the larger skill", () => {
    const old = [{ hash: "s", size: 100 }, { hash: "x", size: 300 }];
    const smaller = [{ hash: "x", size: 300 }];
    expect(similarity(smaller, old)).toBe(0.75);
    expect(similarity(old, smaller)).toBe(0.75);
  });

  it("counts a repeated file once per match", () => {
    expect(similarity([{ hash: "x", size: 10 }, { hash: "x", size: 10 }], [{ hash: "x", size: 10 }]))
      .toBe(0.5);
  });

  it("calls 70% a successor", () => {
    expect(SUCCESSOR_SIMILARITY).toBe(0.7);
    expect(similarity([], [])).toBe(0);
  });
});

describe("classifyUpdateTier", () => {
  it("calls every update free until Phase 7", () => {
    expect(classifyUpdateTier()).toBe("free");
  });
});
