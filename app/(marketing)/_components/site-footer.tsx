import Link from "next/link";
import { getLogo } from "@/lib/brand";
import {
  COMMUNITY_URL,
  DOCS_PATH,
  FEEDBACK_URL,
  GITHUB_URL,
} from "@/lib/constants";
import { Container } from "./container";

const COLUMNS = [
  {
    heading: "Product",
    links: [
      { label: "Get started", href: "/sign-up" },
      { label: "Sign in", href: "/sign-in" },
      { label: "Docs", href: DOCS_PATH },
      { label: "Quickstart", href: `${DOCS_PATH}/quickstart/publish` },
    ],
  },
  {
    heading: "Support",
    links: [
      { label: "Community", href: COMMUNITY_URL },
      { label: "GitHub", href: GITHUB_URL },
      { label: "Send feedback", href: FEEDBACK_URL },
    ],
  },
  {
    heading: "Legal",
    links: [
      { label: "Terms", href: "/legal/terms" },
      { label: "Privacy", href: "/legal/privacy" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <Container className="grid gap-12 py-16 sm:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          {getLogo("md")}
          <p className="mt-3 max-w-[16rem] text-[14px] leading-relaxed text-fg/55">
            Sell to agents, everywhere.
          </p>
        </div>
        {COLUMNS.map((column) => (
          <div key={column.heading}>
            <p className="text-[13px] font-medium text-fg">{column.heading}</p>
            <ul className="mt-4 space-y-3 text-[14px]">
              {column.links.map((link) => (
                <li key={link.label}>
                  <Link
                    href={link.href}
                    className="text-fg/55 transition-colors hover:text-fg"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>
      <Container className="flex flex-col gap-2 border-t border-line py-6 text-[13px] text-fg/45 sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} Varis</p>
        <p>Built for agents, and the people who run them.</p>
      </Container>
    </footer>
  );
}
