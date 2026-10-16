import type { Metadata } from "next";
import { ArrowUpRight, Gauge, ScrollText, ShieldCheck, Undo2 } from "lucide-react";
import Link from "next/link";
import {
  COMMUNITY_URL,
  DOCS_PATH,
  VARIS_API_BASE_URL,
  VARIS_APP_URL,
} from "@/lib/constants";
import { CallSequence } from "./_components/call-sequence";
import { CallTrace } from "./_components/call-trace";
import { Container } from "./_components/container";
import { CopyButton } from "./_components/copy-button";
import { PublishTerminal } from "./_components/publish-terminal";
import { Reveal } from "./_components/reveal";
import { RouteDiff } from "./_components/route-diff";

const DESCRIPTION =
  "Varis is where AI agents find and pay for the services they need. Put a price on something you already run, and get paid every time an agent calls it.";

export const metadata: Metadata = {
  metadataBase: new URL(VARIS_APP_URL),
  title: { absolute: "Varis: sell to AI agents, by the call" },
  description: DESCRIPTION,
  openGraph: {
    title: "Varis",
    description: DESCRIPTION,
    url: "/",
    siteName: "Varis",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "Varis", description: DESCRIPTION },
};

export default function Home() {
  return (
    <main className="flex-1">
      <Hero />
      <UseCases />
      <Implementation />
      <Architecture />
      <TwoSides />
      <Docs />
      <Outlook />
      <Closing />
    </main>
  );
}

/* -------------------------------------------------------------------------- */

function Hero() {
  return (
    <section className="relative overflow-hidden pt-20 pb-24 sm:pt-28 sm:pb-32">
      <Container className="flex flex-col items-center text-center">
        <Reveal>
          <h1 className="display max-w-[14ch]">
            Your next customer isn&rsquo;t a person.
          </h1>
        </Reveal>
        <Reveal delay={80}>
          <p className="lead mt-7 max-w-[36rem] text-fg/65">
            Varis is where AI agents find and pay for the services they need to
            get work done. Put a price on something you already run, and get
            paid every time an agent calls it.
          </p>
        </Reveal>
        <Reveal delay={160} className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/sign-up"
            className="press inline-flex h-12 items-center rounded-full bg-fg px-6 text-[15px] font-medium text-bg hover:opacity-85"
          >
            Get started
          </Link>
          <Link
            href={DOCS_PATH}
            className="press inline-flex h-12 items-center rounded-full border border-line-strong px-6 text-[15px] font-medium text-fg hover:bg-fg/[0.04]"
          >
            Read the docs
          </Link>
        </Reveal>

        <Reveal delay={260} className="relative isolate mt-16 w-full max-w-[760px] sm:mt-20">
          <div aria-hidden className="hero-glow" />
          <CallTrace />
        </Reveal>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

/** A section's opening: the headline carries the message, the lead adds one more thing. */
function SectionIntro({
  headline,
  lead,
  className = "",
}: {
  headline: React.ReactNode;
  lead?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`max-w-[44rem] ${className}`}>
      <Reveal>
        <h2 className="headline">{headline}</h2>
      </Reveal>
      {lead && (
        <Reveal delay={80}>
          <p className="lead mt-6 text-fg/60">{lead}</p>
        </Reveal>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

// One example per kind of thing agents buy. The same four services play in
// the hero's call trace, so the page tells one story.
const USE_CASES = [
  {
    kind: "Content",
    hue: "pink",
    title: "Your writing, read by the piece.",
    line:
      "Research, reports, and archives that used to sit behind a subscription, sold one read at a time.",
    slug: "market-brief",
    price: "$0.25",
  },
  {
    kind: "Compute",
    hue: "amber",
    title: "Heavy lifting, by the job.",
    line:
      "Transcription, rendering, and inference. The work an agent can’t do on its own.",
    slug: "transcribe",
    price: "$0.05",
  },
  {
    kind: "Data",
    hue: "teal",
    title: "A query, not a licence.",
    line:
      "Agents pay for exactly the rows they need, at the moment they need them.",
    slug: "fx-rates",
    price: "$0.01",
  },
  {
    kind: "Tools",
    hue: "blue",
    title: "The API you already run.",
    line:
      "Put a price on endpoints you’ve already built, and agents start calling them.",
    slug: "pdf-to-markdown",
    price: "$0.02",
  },
] as const;

function UseCases() {
  return (
    <section className="py-24 sm:py-32">
      <Container>
        <SectionIntro
          headline="If an agent needs it to finish the job, you can sell it."
          lead="Agents do real work for people now, and they keep running into things they can't do alone. Anything you can serve over HTTPS, you can put a price on."
        />

        <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:mt-20 lg:grid-cols-4">
          {USE_CASES.map((item, i) => (
            <Reveal key={item.kind} delay={i * 70} className="flex">
              <article
                style={{ "--card-hue": `var(--hue-${item.hue})` } as React.CSSProperties}
                className="use-case flex flex-1 flex-col rounded-[20px] border border-line p-6"
              >
                <p className="flex items-center gap-2 text-[13px] font-medium">
                  <span aria-hidden className="use-case-dot size-1.5 rounded-full" />
                  <span className="use-case-kind">{item.kind}</span>
                </p>
                <h3 className="title mt-5">{item.title}</h3>
                <p className="mt-3 text-[15px] leading-relaxed text-fg/60">
                  {item.line}
                </p>
                <p className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-4 font-mono text-[13px]">
                  <span className="truncate text-fg/75">{item.slug}</span>
                  <span className="shrink-0 text-fg/50">{item.price} per call</span>
                </p>
              </article>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

const ADDITIONS = [
  "Import the SDK.",
  "Describe the service next to its route. Your types become its schemas.",
  "Check that the request really came from Varis.",
];

function Implementation() {
  return (
    <section className="border-t border-line py-24 sm:py-32">
      <Container>
        <SectionIntro
          headline="Three commands and three lines of code."
          lead="Install the SDK and the CLI, then publish. Varis reads the types you already wrote, so there are no schemas to maintain by hand."
        />

        <div className="mt-14 grid items-start gap-6 lg:mt-20 lg:grid-cols-12 lg:gap-8">
          <Reveal className="min-w-0 lg:col-span-7">
            <RouteDiff />
          </Reveal>

          <div className="flex min-w-0 flex-col gap-8 lg:col-span-5 lg:pt-2">
            <Reveal delay={80}>
              <ol className="space-y-5">
                {ADDITIONS.map((line, i) => (
                  <li key={line} className="flex gap-4">
                    <span className="step-number flex size-7 shrink-0 items-center justify-center rounded-full font-mono text-[12px] font-bold">
                      {i + 1}
                    </span>
                    <p className="pt-0.5 text-[16px] leading-relaxed text-fg/75">
                      {line}
                    </p>
                  </li>
                ))}
              </ol>
            </Reveal>
            <Reveal delay={160}>
              <PublishTerminal />
            </Reveal>
            <Reveal delay={200}>
              <p className="text-[14px] leading-relaxed text-fg/55">
                Not on TypeScript yet? Write <code className="font-mono text-fg/80">varis.json</code>{" "}
                by hand and publish it with the CLI or <code className="font-mono text-fg/80">curl</code>.{" "}
                <Link
                  href={`${DOCS_PATH}/sdks/other-languages`}
                  className="whitespace-nowrap text-fg underline decoration-fg/25 underline-offset-[3px] hover:decoration-fg/60"
                >
                  See how
                </Link>
              </p>
            </Reveal>
          </div>
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

const GUARANTEES = [
  {
    icon: ShieldCheck,
    title: "Every request is signed.",
    line:
      "Varis signs each call with Ed25519, and one line in your handler checks it. Nobody else can pass for Varis.",
  },
  {
    icon: Gauge,
    title: "Agents spend within limits.",
    line:
      "Each agent has its own daily and per-call limits, set by the person who runs it.",
  },
  {
    icon: Undo2,
    title: "A failed call costs nothing.",
    line:
      "If a service times out, errors, or returns the wrong shape, the charge reverses on its own.",
  },
  {
    icon: ScrollText,
    title: "Every credit is accounted for.",
    line:
      "Holds, settlements, and reversals go into an append-only ledger. Nothing is edited after the fact.",
  },
];

function Architecture() {
  return (
    <section className="border-t border-line py-24 sm:py-32">
      <Container>
        <SectionIntro
          headline="Varis handles everything between the call and the payout."
          lead="Your service keeps running where it runs today. Varis sits in front of it, checks who's calling and whether they can pay, and only charges when you deliver."
        />

        <div className="mt-14 grid items-start gap-12 lg:mt-20 lg:grid-cols-12 lg:gap-16">
          <Reveal className="min-w-0 lg:col-span-7">
            <CallSequence />
          </Reveal>

          <ul className="grid gap-x-8 gap-y-9 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-1 lg:pt-4">
            {GUARANTEES.map(({ icon: Icon, title, line }, i) => (
              <li key={title}>
                <Reveal delay={i * 70} className="flex gap-4">
                  <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-fg/45" strokeWidth={1.75} />
                  <div>
                    <h3 className="text-[16px] font-medium tracking-[-0.01em]">{title}</h3>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-fg/60">{line}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

// Always the production URL: this is what a visitor pastes into Claude.
// MCP_RESOURCE_URL in lib/constants.ts points at localhost under next dev.
const MCP_URL = `${VARIS_API_BASE_URL}/v1/mcp`;

const EXAMPLE_PRICES = ["Free", "$0.01", "$0.25", "$1.00"];

function TwoSides() {
  return (
    <section className="border-t border-line py-24 sm:py-32">
      <Container className="grid gap-4 lg:grid-cols-2">
        <Reveal className="flex">
          <SideCard
            eyebrow="For providers"
            headline="You set the price, in dollars."
            body="Charge per call, from a cent up, or make it free. Your earnings add up as agents call, and they're paid out to your bank every month."
            link={{ label: "Publish your first service", href: `${DOCS_PATH}/quickstart/publish` }}
          >
            <ul className="flex flex-wrap gap-2">
              {EXAMPLE_PRICES.map((price) => (
                <li
                  key={price}
                  className="rounded-full border border-line bg-bg px-3.5 py-1.5 font-mono text-[13px] text-fg/75"
                >
                  {price}
                  {price !== "Free" && <span className="text-fg/40"> / call</span>}
                </li>
              ))}
            </ul>
          </SideCard>
        </Reveal>

        <Reveal delay={80} className="flex">
          <SideCard
            eyebrow="For people running agents"
            headline="Give your agent a budget, not your card."
            body="Top up a balance, then add Varis to Claude as a custom connector. You sign in once and choose what it can spend per day and per call."
            link={{ label: "Connect an assistant", href: `${DOCS_PATH}/use/connect-an-assistant` }}
          >
            <div className="flex items-center gap-2 rounded-xl border border-line bg-bg py-1.5 pr-1.5 pl-4">
              <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-fg/80">
                {MCP_URL}
              </code>
              <CopyButton text={MCP_URL} />
            </div>
          </SideCard>
        </Reveal>
      </Container>
    </section>
  );
}

function SideCard({
  eyebrow,
  headline,
  body,
  link,
  children,
}: {
  eyebrow: string;
  headline: string;
  body: string;
  link: { label: string; href: string };
  children: React.ReactNode;
}) {
  return (
    <article className="flex flex-1 flex-col rounded-[24px] border border-line bg-[var(--surface)] p-7 sm:p-10">
      <p className="text-[13px] font-medium text-fg/50">{eyebrow}</p>
      <h2 className="mt-4 text-[1.75rem] leading-[1.12] font-medium tracking-[-0.025em] text-balance sm:text-[2.125rem]">
        {headline}
      </h2>
      <p className="mt-4 max-w-[30rem] text-[16px] leading-relaxed text-fg/60">{body}</p>
      <div className="mt-8">{children}</div>
      <ArrowLink href={link.href} className="mt-auto self-start pt-10">
        {link.label}
      </ArrowLink>
    </article>
  );
}

/** A text link with an arrow that nudges forward on hover. */
function ArrowLink({
  href,
  className = "",
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`group inline-flex items-center gap-1.5 text-[15px] font-medium text-fg ${className}`}
    >
      {children}
      <span aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5">
        →
      </span>
    </Link>
  );
}

/* -------------------------------------------------------------------------- */

const DOC_LINKS = [
  {
    title: "Publish a service",
    line: "From an empty project to a priced, live service in about three minutes.",
    href: `${DOCS_PATH}/quickstart/publish`,
  },
  {
    title: "Connect an agent",
    line: "Hook up Claude or your own agent, and make its first paid call.",
    href: `${DOCS_PATH}/quickstart/agent`,
  },
  {
    title: "TypeScript SDK",
    line: "Declare services and verify requests with @usevaris/sdk.",
    href: `${DOCS_PATH}/sdks/typescript`,
  },
  {
    title: "CLI",
    line: "Install it on macOS, Linux, or Windows, then sign in, test, and publish.",
    href: `${DOCS_PATH}/cli/install`,
  },
  {
    title: "API reference",
    line: "Every endpoint, and the credential each one takes.",
    href: `${DOCS_PATH}/reference`,
  },
  {
    title: "For coding agents",
    line: "The whole docs as one text file. Hand it to Claude Code or Cursor.",
    href: `${DOCS_PATH}/llms.txt`,
  },
];

function Docs() {
  return (
    <section className="border-t border-line py-24 sm:py-32">
      <Container>
        <SectionIntro
          headline="It's all in the docs."
          lead="From your first published service to your agent's first call, every step is written down."
        />
        <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:mt-20 lg:grid-cols-3">
          {DOC_LINKS.map((doc, i) => (
            <Reveal key={doc.title} delay={(i % 3) * 70} className="flex">
              <Link
                href={doc.href}
                className="doc-card press group flex flex-1 flex-col rounded-[20px] border border-line p-6"
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="text-[16px] font-medium tracking-[-0.01em]">{doc.title}</span>
                  <ArrowUpRight
                    aria-hidden
                    className="size-4 text-fg/35 transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg"
                  />
                </span>
                <span className="mt-2 text-[15px] leading-relaxed text-fg/60">{doc.line}</span>
              </Link>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

const NEXT = [
  {
    title: "More languages.",
    line: "TypeScript has an SDK today. Any language can already publish with a hand-written varis.json.",
  },
  {
    title: "Prices below a cent.",
    line: "Down to a tenth of a cent, for the smallest jobs.",
  },
  {
    title: "An official Claude connector.",
    line: "Connect from Claude's directory, with no URL to paste.",
  },
];

function Outlook() {
  return (
    <section className="border-t border-line py-24 sm:py-32">
      <Container className="grid gap-14 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-7">
          <Reveal>
            <h2 className="headline">
              Soon, a lot of the internet&rsquo;s customers will be agents.
            </h2>
          </Reveal>
          <Reveal delay={80}>
            <p className="lead mt-6 max-w-[36rem] text-fg/60">
              They&rsquo;ll buy research, compute, data, and tools to get work
              done for the people who run them. That market should be open to
              anyone with something useful to sell, wherever they are. Varis is
              how they sell it.
            </p>
          </Reveal>
        </div>

        <div className="lg:col-span-5 lg:pt-3">
          <Reveal delay={120}>
            <p className="text-[13px] font-medium text-fg/50">What&rsquo;s next</p>
          </Reveal>
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {NEXT.map((item, i) => (
              <li key={item.title}>
                <Reveal delay={160 + i * 70} className="py-5">
                  <h3 className="text-[16px] font-medium tracking-[-0.01em]">{item.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-fg/60">{item.line}</p>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function Closing() {
  return (
    <section className="relative isolate overflow-hidden border-t border-line py-28 sm:py-40">
      <div aria-hidden className="hero-glow closing-glow" />
      <Container className="flex flex-col items-center text-center">
        <Reveal>
          <h2 className="display max-w-[16ch]">
            Put your first service in front of agents today.
          </h2>
        </Reveal>
        <Reveal delay={80}>
          <p className="lead mt-6 max-w-[30rem] text-fg/60">
            Sign up, and you get $5 in credits to try it from the other side
            too.
          </p>
        </Reveal>
        <Reveal delay={160} className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/sign-up"
            className="press inline-flex h-12 items-center rounded-full bg-fg px-6 text-[15px] font-medium text-bg hover:opacity-85"
          >
            Get started
          </Link>
          <Link
            href={COMMUNITY_URL}
            className="press inline-flex h-12 items-center rounded-full border border-line-strong px-6 text-[15px] font-medium text-fg hover:bg-fg/[0.04]"
          >
            Ask the community
          </Link>
        </Reveal>
      </Container>
    </section>
  );
}
