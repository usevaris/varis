import { describe, expect, it } from "vitest";
import {
  BACK_TO_WEBSITE_LINK,
  isCurrentLink,
  JOIN_LINK,
  LEGAL_LINKS,
  SIGN_IN_LINK,
  SITE_NAV_LINKS,
  sidebarContentFor,
} from "./site-links";

describe("sidebarContentFor", () => {
  it.each(["/", "/agent-services", "/legalese"])("gives %s the website's links", (pathname) => {
    expect(sidebarContentFor(pathname)).toEqual({
      label: "Main",
      links: SITE_NAV_LINKS,
      actions: [SIGN_IN_LINK],
      button: JOIN_LINK,
    });
  });

  it.each(["/legal/terms", "/legal/privacy"])(
    "gives %s the legal documents and a way back",
    (pathname) => {
      expect(sidebarContentFor(pathname)).toEqual({
        label: "Legal documents",
        links: LEGAL_LINKS,
        actions: [BACK_TO_WEBSITE_LINK, SIGN_IN_LINK],
      });
    },
  );
});

describe("isCurrentLink", () => {
  const home = { label: "Home", href: "/" };
  const research = { label: "Research", href: "/research" };

  it("matches a page and the pages under it", () => {
    expect(isCurrentLink(research, "/research")).toBe(true);
    expect(isCurrentLink(research, "/research/agent-skills-supply-chain")).toBe(true);
    expect(isCurrentLink(research, "/researchers")).toBe(false);
  });

  it("keeps Home to the homepage alone", () => {
    expect(isCurrentLink(home, "/")).toBe(true);
    expect(isCurrentLink(home, "/research")).toBe(false);
  });

  it("never marks an external link current", () => {
    expect(isCurrentLink({ label: "Docs", href: "/docs", external: true }, "/docs")).toBe(false);
  });
});
