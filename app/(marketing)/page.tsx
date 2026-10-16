import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  COMMUNITY_URL,
  DOCS_PATH,
  VARIS_API_BASE_URL,
  VARIS_APP_URL,
} from "@/lib/constants";
import { Container } from "./_components/container";
import { CopyButton } from "./_components/copy-button";
import { Reveal } from "./_components/reveal";
import { AssistantWindow } from "./_components/surfaces/assistant-window";
import { BudgetWidget } from "./_components/surfaces/budget-widget";
import {
  BriefCard,
  PdfToMarkdown,
  RatesWidget,
  TranscriptCard,
} from "./_components/surfaces/buy-visuals";
import { ConnectorDialog } from "./_components/surfaces/connector-dialog";
import { DashboardWindow } from "./_components/surfaces/dashboard-window";
import { EditorWindow } from "./_components/surfaces/editor-window";
import {
  ConsentSheet,
  SearchResults,
  SignedRequest,
  TransactionList,
} from "./_components/surfaces/handles-visuals";
import { EarningNotification } from "./_components/surfaces/notification";
import { TerminalWindow } from "./_components/surfaces/terminal-window";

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

// Always the production URL: this is what a visitor pastes into their AI
// client. MCP_RESOURCE_URL in lib/constants.ts is localhost under next dev.
const MCP_URL = `${VARIS_API_BASE_URL}/v1/mcp`;

export default function Home() {
  return (
    <main className="flex-1 overflow-x-clip">
      <Hero />
      <WhatAgentsBuy />
      <ThreeLines />
      <WhatVarisHandles />
      <AnyClient />
      <GettingPaid />
      <Docs />
      <Outlook />
      <Closing />
    </main>
  );
}

/* -------------------------------------------------------------------------- */
/* Building blocks                                                            */
/* -------------------------------------------------------------------------- */

type Wallpaper = "dawn" | "ocean" | "dusk" | "mint" | "ember";

/** A section's opening: an eyebrow, the headline that carries the message, and one more line. */
function SectionIntro({
  eyebrow,
  headline,
  lead,
}: {
  eyebrow: string;
  headline: ReactNode;
  lead?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[52rem] text-center">
      <Reveal>
        <p className="eyebrow text-[hsl(var(--hue-blue))]">{eyebrow}</p>
        <h2 className="headline mt-3">{headline}</h2>
      </Reveal>
      {lead && (
        <Reveal delay={80}>
          <p className="lead mx-auto mt-6 max-w-[40rem] text-ink-2">{lead}</p>
        </Reveal>
      )}
    </div>
  );
}

/** A coloured field for glass to sit on. */
function Stage({
  wallpaper,
  className = "",
  children,
}: {
  wallpaper: Wallpaper;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div data-wallpaper={wallpaper} className={`wallpaper ${className}`}>
      {children}
    </div>
  );
}

/** One cell of a bento grid: a headline and a line of text over a picture. */
function Tile({
  eyebrow,
  hue,
  headline,
  line,
  wallpaper,
  className = "",
  wellClassName = "",
  delay = 0,
  children,
}: {
  eyebrow?: string;
  hue?: string;
  headline: string;
  line: string;
  wallpaper: Wallpaper;
  className?: string;
  wellClassName?: string;
  delay?: number;
  children: ReactNode;
}) {
  return (
    <Reveal delay={delay} className={`flex ${className}`}>
      <article className="tile flex flex-1 flex-col p-3">
        <div className="px-5 pt-6 pb-7 sm:px-7 sm:pt-8">
          {eyebrow && (
            <p
              style={{ color: `hsl(var(--hue-${hue}))` }}
              className="text-[14px] font-medium"
            >
              {eyebrow}
            </p>
          )}
          <h3 className="tile-headline mt-2">{headline}</h3>
          <p className="mt-3 max-w-[34rem] text-[16px] leading-relaxed text-ink-2">{line}</p>
        </div>
        <Stage
          wallpaper={wallpaper}
          className={`mt-auto flex min-h-[280px] items-center justify-center rounded-[22px] p-5 sm:p-8 ${wellClassName}`}
        >
          {children}
        </Stage>
      </article>
    </Reveal>
  );
}

function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="press inline-flex h-12 items-center rounded-full bg-fg px-7 text-[16px] font-medium text-bg hover:opacity-85"
    >
      {children}
    </Link>
  );
}

/** A text link with a chevron, Apple's secondary call to action. */
function TextLink({
  href,
  className = "",
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`group inline-flex items-center gap-1 text-[16px] font-medium text-(--link) hover:underline hover:underline-offset-4 ${className}`}
    >
      {children}
      <span aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5">
        ›
      </span>
    </Link>
  );
}

function seq(ms: number): CSSProperties {
  return { "--seq": `${ms}ms` } as CSSProperties;
}

/* -------------------------------------------------------------------------- */
/* Hero                                                                       */
/* -------------------------------------------------------------------------- */

function Hero() {
  return (
    <section className="pt-16 pb-24 sm:pt-24 sm:pb-36">
      <Container className="flex flex-col items-center text-center">
        <Reveal>
          <h1 className="display max-w-[19ch]">Your next customer isn&rsquo;t a person.</h1>
        </Reveal>
        <Reveal delay={80}>
          <p className="lead mt-6 max-w-[38rem] text-ink-2">
            AI agents now find, pay for, and call the services they need to get
            work done. Put a price on something you already run, and get paid
            every time one calls it.
          </p>
        </Reveal>
        <Reveal delay={160} className="mt-9 flex flex-wrap items-center justify-center gap-x-7 gap-y-4">
          <PrimaryButton href="/sign-up">Get started</PrimaryButton>
          <TextLink href={DOCS_PATH}>Read the docs</TextLink>
        </Reveal>
      </Container>

      <Container className="mt-14 sm:mt-20">
        <Reveal delay={240}>
          <Stage
            wallpaper="dawn"
            className="flex flex-col gap-4 rounded-[28px] px-3 pt-4 sm:rounded-[36px] sm:px-8 sm:pt-8 lg:block lg:h-[680px] lg:p-0"
          >
            {/* The provider's side: earnings arriving as calls settle. */}
            <div className="relative z-20 mx-auto w-full max-w-[340px] lg:absolute lg:top-10 lg:right-10 lg:mx-0">
              {/* An earlier notification, stacked behind: only its edge shows. */}
              <div
                aria-hidden
                className="glass seq absolute inset-x-3 top-0 h-full translate-y-2.5 rounded-[22px] opacity-70"
                style={seq(1600)}
              />
              <div className="seq-drop relative" style={seq(2300)}>
                <EarningNotification amount="$0.02" service="pdf-to-markdown" />
              </div>
            </div>

            {/* The buyer's side: an agent spending within its limit. */}
            <BudgetWidget className="seq absolute bottom-10 left-10 z-20 hidden lg:block" />

            <AssistantWindow className="h-[520px] w-full rounded-b-none sm:h-[560px] lg:absolute lg:top-[72px] lg:left-1/2 lg:h-[640px] lg:w-[800px] lg:-translate-x-1/2" />
          </Stage>
        </Reveal>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* What agents buy                                                            */
/* -------------------------------------------------------------------------- */

function WhatAgentsBuy() {
  return (
    <section className="pb-24 sm:pb-36">
      <Container>
        <SectionIntro
          eyebrow="What agents buy"
          headline="If an agent needs it to finish the job, you can sell it."
          lead="Data, compute, content, and tools. Anything you can serve over HTTPS, you can put a price on."
        />
        <div className="mt-14 grid gap-4 sm:mt-20 lg:grid-cols-6">
          <Tile
            className="lg:col-span-4"
            eyebrow="Data"
            hue="teal"
            headline="A query, not a licence."
            line="Agents pay for exactly the rows they need, at the moment they need them."
            wallpaper="ocean"
          >
            <RatesWidget />
          </Tile>
          <Tile
            className="lg:col-span-2"
            eyebrow="Compute"
            hue="amber"
            headline="Heavy lifting, by the job."
            line="Transcription, rendering, and inference. The work an agent can't do on its own."
            wallpaper="ember"
            delay={80}
          >
            <TranscriptCard />
          </Tile>
          <Tile
            className="lg:col-span-2"
            eyebrow="Content"
            hue="pink"
            headline="Your writing, read by the piece."
            line="Research and reports that used to need a subscription, sold one read at a time."
            wallpaper="dusk"
          >
            <BriefCard />
          </Tile>
          <Tile
            className="lg:col-span-4"
            eyebrow="Tools"
            hue="blue"
            headline="The API you already run."
            line="Put a price on endpoints you've already built, and agents start calling them."
            wallpaper="mint"
            delay={80}
          >
            <PdfToMarkdown />
          </Tile>
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Three lines of code, one command                                           */
/* -------------------------------------------------------------------------- */

const COUNTS = [
  {
    number: "3",
    label: "lines of code",
    line: "The import, the service declaration, and the request check.",
  },
  {
    number: "1",
    label: "command",
    line: "varis publish. The first time, it signs you in too.",
  },
  {
    number: "0",
    label: "schemas to write",
    line: "Your TypeScript types become the JSON Schemas agents call against.",
  },
];

function ThreeLines() {
  return (
    <section className="pb-24 sm:pb-36">
      <Container>
        <SectionIntro
          eyebrow="For developers"
          headline="Three lines of code. One command."
          lead="Add the SDK to the route you already have, then run varis publish. Your service is live, priced, and searchable by every agent on Varis."
        />

        <Reveal className="mt-14 sm:mt-20">
          <Stage
            wallpaper="dusk"
            className="flex flex-col gap-4 rounded-[28px] p-3 sm:rounded-[36px] sm:p-8 lg:block lg:h-[640px] lg:p-0"
          >
            <EditorWindow className="h-[480px] lg:absolute lg:top-12 lg:left-12 lg:h-[620px] lg:w-[64%]" />
            <TerminalWindow className="lg:absolute lg:right-12 lg:bottom-12 lg:z-10 lg:w-[44%]" />
          </Stage>
        </Reveal>

        <div className="mx-auto mt-16 grid max-w-[60rem] gap-10 text-center sm:mt-20 sm:grid-cols-3">
          {COUNTS.map((count, i) => (
            <Reveal key={count.label} delay={i * 80}>
              <p className="text-[clamp(3.5rem,7vw,5rem)] leading-none font-medium tracking-[-0.05em] tabular-nums">
                {count.number}
              </p>
              <p className="mt-2 text-[17px] font-medium">{count.label}</p>
              <p className="mx-auto mt-2 max-w-[17rem] text-[15px] leading-relaxed text-ink-2">
                {count.line}
              </p>
            </Reveal>
          ))}
        </div>

        <Reveal className="mt-12 text-center">
          <p className="text-[15px] text-ink-2">
            Not on TypeScript? Write <code className="font-mono text-fg">varis.json</code> by hand
            and publish it with the CLI or <code className="font-mono text-fg">curl</code>.{" "}
            <TextLink href={`${DOCS_PATH}/sdks/other-languages`} className="text-[15px]">
              See how
            </TextLink>
          </p>
        </Reveal>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* What Varis handles                                                         */
/* -------------------------------------------------------------------------- */

function WhatVarisHandles() {
  return (
    <section className="pb-24 sm:pb-36">
      <Container>
        <SectionIntro
          eyebrow="Under the hood"
          headline="Varis handles everything between the call and the payout."
          lead="Your service keeps running where it runs today. Varis brings it buyers, checks who's calling and whether they can pay, and only charges when you deliver."
        />
        <div className="mt-14 grid gap-4 sm:mt-20 lg:grid-cols-6">
          <Tile
            className="lg:col-span-2"
            headline="Agents find you on their own."
            line="Every service is searchable over MCP and HTTP, with its price up front."
            wallpaper="mint"
          >
            <SearchResults />
          </Tile>
          <Tile
            className="lg:col-span-4"
            headline="Every request is signed."
            line="Varis signs each call with Ed25519, and one line in your handler checks it. Nobody else can pass for Varis."
            wallpaper="dusk"
            delay={80}
          >
            <SignedRequest />
          </Tile>
          <Tile
            className="lg:col-span-3"
            headline="People set the budget."
            line="Whoever runs the agent chooses what it can spend per call and per day, right when they connect it."
            wallpaper="dawn"
          >
            <ConsentSheet />
          </Tile>
          <Tile
            className="lg:col-span-3"
            headline="A failed call costs nothing."
            line="If a service times out or returns the wrong shape, the held amount goes straight back. Every hold and settlement lands in an append-only ledger."
            wallpaper="ocean"
            delay={80}
          >
            <TransactionList />
          </Tile>
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Any MCP client                                                             */
/* -------------------------------------------------------------------------- */

// The clients the docs walk through (docs: use/connect-an-assistant). Names
// only, as text.
const CLIENTS = ["Claude", "ChatGPT", "Cursor", "VS Code", "Claude Code"];

function AnyClient() {
  return (
    <section className="pb-24 sm:pb-36">
      <Container>
        <Reveal>
          <div className="tile grid gap-3 p-3 lg:grid-cols-2">
            <div className="flex flex-col justify-center px-5 py-8 sm:px-10 sm:py-12">
              <p className="eyebrow text-[hsl(var(--hue-blue))]">For people running agents</p>
              <h2 className="headline mt-3 text-[clamp(2rem,4vw,3.25rem)]!">
                Connect from any AI client that speaks MCP.
              </h2>
              <p className="lead mt-6 text-ink-2">
                Claude, ChatGPT, Cursor, VS Code, and every other client that
                supports MCP with OAuth. Paste one URL, sign in, and give your
                agent a budget instead of your card.
              </p>
              <div className="mt-8 flex max-w-[26rem] items-center gap-2 rounded-[14px] bg-bg py-1.5 pr-1.5 pl-4">
                <code className="min-w-0 flex-1 truncate font-mono text-[14px]">{MCP_URL}</code>
                <CopyButton text={MCP_URL} />
              </div>
              <TextLink href={`${DOCS_PATH}/use/connect-an-assistant`} className="mt-6 self-start">
                Connect an assistant
              </TextLink>
            </div>

            <Stage
              wallpaper="mint"
              className="flex min-h-[460px] flex-col items-center justify-center gap-6 rounded-[22px] p-5 sm:p-10 lg:min-h-[600px]"
            >
              <ul
                aria-label="Clients that connect to Varis"
                className="flex max-w-[440px] flex-wrap justify-center gap-2"
              >
                {CLIENTS.map((client, i) => (
                  <li key={client} className="glass rounded-full text-[14px] font-medium">
                    <Reveal delay={200 + i * 70} className="px-4 py-2">{client}</Reveal>
                  </li>
                ))}
                <li className="rounded-full px-2 py-2 text-[14px] font-medium text-fg/70">and more</li>
              </ul>
              <ConnectorDialog url={MCP_URL} />
            </Stage>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Getting paid                                                               */
/* -------------------------------------------------------------------------- */

function GettingPaid() {
  return (
    <section className="pb-24 sm:pb-36">
      <Container>
        <SectionIntro
          eyebrow="Getting paid"
          headline="You set the price, in dollars. We pay you every month."
          lead="Charge per call, from a cent up, or make it free. Agents pay from prepaid balances, so there's never an invoice to chase."
        />
        <Reveal className="mt-14 sm:mt-20">
          <Stage
            wallpaper="ember"
            className="flex justify-center rounded-[28px] px-3 pt-4 sm:rounded-[36px] sm:px-12 sm:pt-14"
          >
            <DashboardWindow className="w-full max-w-[980px] rounded-b-none" />
          </Stage>
        </Reveal>
        <Reveal className="mt-10 text-center">
          <TextLink href={`${DOCS_PATH}/quickstart/publish`}>Publish your first service</TextLink>
        </Reveal>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Docs                                                                       */
/* -------------------------------------------------------------------------- */

const DOC_LINKS = [
  {
    title: "Publish a service",
    line: "From an empty project to a priced, live service in about three minutes.",
    href: `${DOCS_PATH}/quickstart/publish`,
  },
  {
    title: "Connect an agent",
    line: "Hook up your AI client or your own agent, and make its first paid call.",
    href: `${DOCS_PATH}/quickstart/agent`,
  },
  {
    title: "TypeScript SDK",
    line: "Declare services and verify requests with @usevaris/sdk.",
    href: `${DOCS_PATH}/sdks/typescript`,
  },
  {
    title: "CLI",
    line: "Install it on macOS, Linux, or Windows, then test and publish.",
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
    <section className="pb-24 sm:pb-36">
      <Container>
        <SectionIntro
          eyebrow="Documentation"
          headline="It's all written down."
          lead="From your first published service to your agent's first call, every step is in the docs."
        />
        <div className="mt-14 grid gap-4 sm:mt-20 sm:grid-cols-2 lg:grid-cols-3">
          {DOC_LINKS.map((doc, i) => (
            <Reveal key={doc.title} delay={(i % 3) * 70} className="flex">
              <Link
                href={doc.href}
                className="tile press group flex flex-1 flex-col p-7 hover:shadow-[0_0_0_1px_var(--line-strong)]"
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="text-[19px] font-medium tracking-[-0.015em]">{doc.title}</span>
                  <ArrowUpRight
                    aria-hidden
                    className="size-5 text-ink-3 transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg"
                  />
                </span>
                <span className="mt-2 text-[15px] leading-relaxed text-ink-2">{doc.line}</span>
              </Link>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Outlook                                                                    */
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
    title: "Official connectors.",
    line: "Varis in your AI client's own directory, with no URL to paste.",
  },
];

function Outlook() {
  return (
    <section className="pb-24 sm:pb-36">
      <Container>
        <SectionIntro
          eyebrow="What's next"
          headline="Soon, a lot of the internet's customers will be agents."
          lead="They'll buy research, compute, data, and tools to get work done for the people who run them. That market should be open to anyone with something useful to sell, wherever they are. Varis is how they sell it."
        />
        <div className="mt-14 grid gap-4 sm:mt-20 sm:grid-cols-3">
          {NEXT.map((item, i) => (
            <Reveal key={item.title} delay={i * 80} className="flex">
              <div className="tile flex-1 p-7">
                <h3 className="text-[19px] font-medium tracking-[-0.015em]">{item.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{item.line}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Closing                                                                    */
/* -------------------------------------------------------------------------- */

function Closing() {
  return (
    <section className="pb-24 sm:pb-32">
      <Container>
        <Reveal>
          <Stage
            wallpaper="dawn"
            className="flex justify-center rounded-[28px] px-3 py-16 sm:rounded-[36px] sm:px-10 sm:py-28"
          >
            <div className="glass flex w-full max-w-[680px] flex-col items-center rounded-[32px] px-6 py-12 text-center sm:px-12 sm:py-16">
              <h2 className="headline">Put your first service in front of agents today.</h2>
              <p className="lead mt-6 max-w-[30rem] text-fg/70">
                Sign up and get $5 in credits to try it from the agent&rsquo;s
                side too.
              </p>
              <div className="mt-9 flex flex-wrap items-center justify-center gap-x-7 gap-y-4">
                <PrimaryButton href="/sign-up">Get started</PrimaryButton>
                <TextLink href={COMMUNITY_URL} className="text-fg!">
                  Ask the community
                </TextLink>
              </div>
            </div>
          </Stage>
        </Reveal>
      </Container>
    </section>
  );
}
