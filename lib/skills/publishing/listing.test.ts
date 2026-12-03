import { describe, expect, it } from "vitest";
import { MAX_PRICE_CENTS, normaliseCategories, readListing } from "./listing";

const CATEGORIES = new Set(["writing", "productivity", "code-review"]);

describe("readListing", () => {
  it("reads a price in cents as credits, and the categories", () => {
    expect(readListing({ price: "500", categories: "writing, productivity" }, CATEGORIES)).toEqual({
      ok: true,
      listing: { priceCredits: 50_000, categories: ["writing", "productivity"], dropped: [] },
    });
  });

  it("reads an unquoted price the same", () => {
    expect(readListing({ price: 500 }, CATEGORIES)).toMatchObject({ ok: true, listing: { priceCredits: 50_000 } });
  });

  it("treats no price, no categories, and no metadata as free and uncategorised", () => {
    const free = { ok: true, listing: { priceCredits: 0, categories: [], dropped: [] } };
    expect(readListing(undefined, CATEGORIES)).toEqual(free);
    expect(readListing({ author: "ada" }, CATEGORIES)).toEqual(free);
    expect(readListing({ categories: "  " }, CATEGORIES)).toEqual(free);
  });

  it("fails a price that isn't a whole number of cents in range, never falling back to free", () => {
    for (const price of ["5.50", "$5", "-1", "five", "", 5.5, String(MAX_PRICE_CENTS + 1)]) {
      expect(readListing({ price }, CATEGORIES).ok).toBe(false);
    }
    expect(readListing({ price: String(MAX_PRICE_CENTS) }, CATEGORIES).ok).toBe(true);
    expect(readListing({ price: " 500 " }, CATEGORIES).ok).toBe(true);
  });

  it("fails a price in dollars, suggesting the same price in cents", () => {
    const result = readListing({ price: 2.5 }, CATEGORIES);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0]).toContain('For $2.50, write `"250"`.');
    const quoted = readListing({ price: "$12.99" }, CATEGORIES);
    expect(quoted.ok).toBe(false);
    if (!quoted.ok) expect(quoted.problems[0]).toContain('For $12.99, write `"1299"`.');
  });

  it("normalises names, and leaves out ones that aren't skill categories", () => {
    expect(readListing({ categories: "Code Review, WRITING, weather" }, CATEGORIES)).toEqual({
      ok: true,
      listing: { priceCredits: 0, categories: ["code-review", "writing"], dropped: ["weather"] },
    });
  });

  it("fails categories given as a list rather than text", () => {
    const result = readListing({ categories: ["writing"] }, CATEGORIES);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0]).toContain("separated by commas");
  });
});

describe("normaliseCategories", () => {
  it("trims, lowercases, hyphenates spaces, and drops empties and repeats", () => {
    expect(normaliseCategories(" Code  Review ,code-review,, Writing ")).toEqual(["code-review", "writing"]);
  });
});
