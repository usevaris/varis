import { describe, expect, it } from "vitest";
import {
  UTM_COOKIE,
  utmCookieValue,
  utmFromCookie,
  utmFromSearchParams,
} from "@/lib/attribution";

describe("utmFromSearchParams", () => {
  it("returns null with no utm_ params", () => {
    expect(utmFromSearchParams(new URLSearchParams())).toBeNull();
    expect(utmFromSearchParams(new URLSearchParams("ref=x&next=/a")))
      .toBeNull();
  });

  it("returns null when every utm_ param is blank", () => {
    expect(utmFromSearchParams(new URLSearchParams("utm_source=%20%20")))
      .toBeNull();
  });

  it("keeps only the params present, trimmed", () => {
    expect(
      utmFromSearchParams(
        new URLSearchParams("utm_source=+LinkedIn+&utm_campaign=L1&utm_term=x"),
      ),
    ).toEqual({ utm_source: "LinkedIn", utm_campaign: "L1" });
  });

  it("cuts long values to 100 characters", () => {
    const utm = utmFromSearchParams(
      new URLSearchParams({ utm_medium: "m".repeat(500) }),
    );
    expect(utm?.utm_medium).toHaveLength(100);
  });
});

describe("utmFromCookie", () => {
  it("returns {} for a missing cookie", () => {
    expect(utmFromCookie(undefined)).toEqual({});
    expect(utmFromCookie("")).toEqual({});
  });

  it("returns {} for malformed JSON", () => {
    expect(utmFromCookie("{utm_source:")).toEqual({});
  });

  it("returns {} for JSON that isn't an object", () => {
    expect(utmFromCookie("null")).toEqual({});
    expect(utmFromCookie('"linkedin"')).toEqual({});
    expect(utmFromCookie("42")).toEqual({});
    expect(utmFromCookie('["linkedin"]')).toEqual({});
  });

  it("drops non-string values and unknown keys", () => {
    expect(
      utmFromCookie(
        JSON.stringify({
          utm_source: "linkedin",
          utm_medium: 7,
          utm_campaign: { id: "L1" },
          first_name: "Ada",
        }),
      ),
    ).toEqual({ utm_source: "linkedin" });
  });

  it("reads what the proxy writes", () => {
    const utm = { utm_source: "x", utm_campaign: "X3" };
    expect(utmFromCookie(JSON.stringify(utm))).toEqual(utm);
  });
});

describe("utmCookieValue", () => {
  it("finds and decodes the cookie among others", () => {
    const value = JSON.stringify({ utm_source: "linkedin" });
    expect(
      utmCookieValue(
        `sb-auth=abc; ${UTM_COOKIE}=${encodeURIComponent(value)}; theme=dark`,
      ),
    ).toBe(value);
  });

  it("returns undefined when the cookie is absent or undecodable", () => {
    expect(utmCookieValue("")).toBeUndefined();
    expect(utmCookieValue("varis_utm_old=1; theme=dark")).toBeUndefined();
    expect(utmCookieValue(`${UTM_COOKIE}=%E0%A4%A`)).toBeUndefined();
  });
});
