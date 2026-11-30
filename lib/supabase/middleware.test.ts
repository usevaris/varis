import { describe, expect, it } from "vitest";
import { isProtectedRoute } from "@/lib/supabase/middleware";

describe("isProtectedRoute", () => {
  it("protects /a and everything under it", () => {
    expect(isProtectedRoute("/a")).toBe(true);
    expect(isProtectedRoute("/a/dashboard")).toBe(true);
    expect(isProtectedRoute("/a/admin/f")).toBe(true);
    expect(isProtectedRoute("/a/authorisation/device")).toBe(true);
  });

  it("leaves every other path public", () => {
    expect(isProtectedRoute("/")).toBe(false);
    expect(isProtectedRoute("/services")).toBe(false);
    expect(isProtectedRoute("/agents")).toBe(false);
    expect(isProtectedRoute("/sign-in")).toBe(false);
    expect(isProtectedRoute("/fund/abc")).toBe(false);
    expect(isProtectedRoute("/agent-services")).toBe(false);
    expect(isProtectedRoute("/about")).toBe(false);
  });

  it("protects an encoded path that decodes under /a", () => {
    expect(isProtectedRoute("/%61/dashboard")).toBe(true);
    expect(isProtectedRoute("/a%2Fdashboard")).toBe(true);
  });

  it("protects a path that won't decode", () => {
    expect(isProtectedRoute("/%E0%A4%A")).toBe(true);
  });
});
