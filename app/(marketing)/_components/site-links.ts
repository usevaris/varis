import { DOCS_PATH, FEEDBACK_URL, GITHUB_URL } from "@/lib/constants";

export type SiteLink = {
  label: string;
  href: string;
  /** Docs and GitHub open in a new tab; the website's pages don't. */
  external?: boolean;
};

/** The sidebar's main links on the website's pages, in order. */
export const SITE_NAV_LINKS: SiteLink[] = [
  { label: "Home", href: "/" },
  // Hidden until the agent services copy is researched. The page still
  // builds at /agent-services; restore this line to list it again.
  // { label: "Services", href: "/agent-services" },
  { label: "Research", href: "/research" },
  { label: "Changelog", href: "/changelog" },
  { label: "Docs", href: DOCS_PATH, external: true },
  { label: "GitHub", href: GITHUB_URL, external: true },
];

/**
 * Every legal document, in order. Titles match the front matter in
 * legal/_content; a new document there needs a line here.
 */
export const LEGAL_LINKS: SiteLink[] = [
  { label: "Terms of service", href: "/legal/terms" },
  { label: "Privacy policy", href: "/legal/privacy" },
];

export const SIGN_IN_LINK: SiteLink = { label: "Sign in", href: "/sign-in" };

export const BACK_TO_WEBSITE_LINK: SiteLink = { label: "Back to website", href: "/" };

/** The boxed button in the sidebar: the homepage's intake form. */
export const JOIN_LINK: SiteLink = { label: "Join as a creator", href: "/#intake" };

export const SITE_FOOTER_LINKS: SiteLink[] = [
  { label: "Terms", href: LEGAL_LINKS[0].href },
  { label: "Privacy", href: LEGAL_LINKS[1].href },
  { label: "Send feedback", href: FEEDBACK_URL, external: true },
];

/** What the sidebar shows on one page. */
export type SidebarContent = {
  /** The nav's accessible name. */
  label: string;
  links: SiteLink[];
  /** Plain links under the nav. */
  actions: SiteLink[];
  /** The boxed button under the actions, if any. */
  button?: SiteLink;
};

const WEBSITE_SIDEBAR: SidebarContent = {
  label: "Main",
  links: SITE_NAV_LINKS,
  actions: [SIGN_IN_LINK],
  button: JOIN_LINK,
};

const LEGAL_SIDEBAR: SidebarContent = {
  label: "Legal documents",
  links: LEGAL_LINKS,
  actions: [BACK_TO_WEBSITE_LINK, SIGN_IN_LINK],
};

/**
 * The legal pages list the legal documents in place of the website's pages,
 * so a reader moves between documents and leaves on purpose.
 */
export function sidebarContentFor(pathname: string): SidebarContent {
  return pathname === "/legal" || pathname.startsWith("/legal/") ? LEGAL_SIDEBAR : WEBSITE_SIDEBAR;
}

/**
 * Whether a sidebar link is the current page. A section's link also stays
 * current on the pages under it, so Research is current on every paper.
 * Home matches only itself.
 */
export function isCurrentLink(link: SiteLink, pathname: string): boolean {
  if (link.external) return false;
  if (pathname === link.href) return true;
  return link.href !== "/" && pathname.startsWith(`${link.href}/`);
}

/** Props that open an external link in a new tab, safely. */
export function newTabProps(link: SiteLink) {
  return link.external ? { target: "_blank", rel: "noopener noreferrer" } : {};
}
