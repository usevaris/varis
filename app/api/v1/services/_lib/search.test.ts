import { beforeEach, describe, expect, it, vi } from "vitest";

// searchServices against a stubbed search_services. The function computes
// the charge in SQL; this checks the discovery shape carries it as price_usd,
// exactly, and never leaks the provider's own price or where it lives.

const calls = vi.hoisted(() => [] as { name: string; args: Record<string, unknown> }[]);

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return {
        data: [{
          id: "var_serv_00000000000001",
          slug: "weather",
          name: "Weather",
          description: "Current weather for a city.",
          instructions: null,
          service_type: "data",
          // search_services returns the charge: 10 cents plus the 2.5% buyer fee.
          price_credits: 1_025,
          version: "1.0.0",
          status: "published",
          provider_name: "Provider",
          categories: ["weather"],
          input_schema: { type: "object" },
          output_schema: { type: "object" },
          created_at: "2026-10-01T00:00:00Z",
          updated_at: "2026-10-01T00:00:00Z",
          rank: 1,
        }],
        error: null,
      };
    },
  }),
}));

import { searchServices } from "./search";

const ARGS = {
  query: null,
  categories: [],
  maxPriceCredits: null,
  limit: 20,
  cursor: null,
  requestId: "var_req_test",
};

beforeEach(() => {
  calls.length = 0;
});

describe("searchServices", () => {
  it("shows the charge as price_usd, exact to the credit", async () => {
    const result = await searchServices(ARGS);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [service] = result.services;
    expect(service.price_usd).toBe("0.1025");
    expect(service).not.toHaveProperty("price_cents");
    expect(service).not.toHaveProperty("endpoint_url");
    expect(service).not.toHaveProperty("rank");
  });

  it("reads one service by id through the same function", async () => {
    await searchServices({ ...ARGS, limit: 1, serviceId: "var_serv_00000000000001" });

    expect(calls[0]).toMatchObject({
      name: "search_services",
      args: { arg_service_id: "var_serv_00000000000001", arg_limit: 2 },
    });
  });

  it("searches everything when no id is given", async () => {
    await searchServices(ARGS);

    expect(calls[0].args.arg_service_id).toBeNull();
  });
});
