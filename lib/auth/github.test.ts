import { describe, expect, it } from "vitest";
import { githubCallbackUrl, githubLinkCallbackUrl } from "@/lib/auth/github";

describe("githubCallbackUrl", () => {
  it("points at the callback on the current origin", () => {
    expect(githubCallbackUrl("http://localhost:3000", null)).toBe(
      "http://localhost:3000/sign-in/callback",
    );
  });

  it("carries a same-site next, encoded", () => {
    expect(
      githubCallbackUrl(
        "https://usevaris.com",
        "/a/authorisation/device?code=WDJB-MJHT",
      ),
    ).toBe(
      "https://usevaris.com/sign-in/callback?next=%2Fa%2Fauthorisation%2Fdevice%3Fcode%3DWDJB-MJHT",
    );
  });

  it("drops a next that could leave the site", () => {
    expect(githubCallbackUrl("https://usevaris.com", "//evil.example")).toBe(
      "https://usevaris.com/sign-in/callback",
    );
  });
});

describe("githubLinkCallbackUrl", () => {
  it("marks the callback as a link, so a failure returns to the page", () => {
    expect(githubLinkCallbackUrl("http://localhost:3000", "/a/skills")).toBe(
      "http://localhost:3000/sign-in/callback?next=%2Fa%2Fskills&link=github",
    );
  });
});
