import { describe, expect, it } from "vitest";
import {
  BACK_TO_WEBSITE_LINK,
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
