import { COMMUNITY_URL, DOCS_PATH, FEEDBACK_URL, GITHUB_URL } from "@/lib/constants";

export type SiteLink = {
  label: string;
  href: string;
  /** Docs, Community, and GitHub open in a new tab; the website's pages don't. */
  external?: boolean;
};

/** The sidebar's main links, in order. */
export const SITE_NAV_LINKS: SiteLink[] = [
  { label: "Home", href: "/" },
  { label: "Agent services", href: "/agent-services" },
  { label: "Docs", href: DOCS_PATH, external: true },
  { label: "Community", href: COMMUNITY_URL, external: true },
  { label: "GitHub", href: GITHUB_URL, external: true },
];

export const SIGN_IN_LINK: SiteLink = { label: "Sign in", href: "/sign-in" };

/** The boxed button in the sidebar: the homepage's intake form. */
export const JOIN_LINK: SiteLink = { label: "Join as a creator", href: "/#intake" };

export const SITE_FOOTER_LINKS: SiteLink[] = [
  { label: "Terms", href: "/legal/terms" },
  { label: "Privacy", href: "/legal/privacy" },
  { label: "Send feedback", href: FEEDBACK_URL, external: true },
];

/** Props that open an external link in a new tab, safely. */
export function newTabProps(link: SiteLink) {
  return link.external ? { target: "_blank", rel: "noopener noreferrer" } : {};
}
