import type { Metadata } from "next";
import { ArrowUpRight, Info } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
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
  DependencyCheck,
  GpuRun,
  HandbookPage,
  ReviewFindings,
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
  twitter: {
    card: "summary_large_image",
    title: "Varis",
    description: DESCRIPTION,
  },
};

// Always the production URL: this is what a visitor pastes into their AI
// client. MCP_RESOURCE_URL in lib/constants.ts is localhost under next dev.
const MCP_URL = `${VARIS_API_BASE_URL}/v1/mcp`;

/*
 * The page tells one story. Jordan Ellis runs engineering at Brightline, a
 * small software company about to ship v2.3. Their assistant clears the
 * release by buying what it needs through Varis, including a security review
 * from security-review, a model Sentinel Labs hosts and sells. Every section
 * shows another side of that one afternoon: what the agent bought, the code
 * Sentinel wrote, what Varis did between the two, how Jordan connected the
 * agent, and what Sentinel earned. The visuals in _components/surfaces share
 * its names and numbers.
 *
 * Written by a British team for an American audience: British spelling,
 * American settings and dollars.
 */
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

/** A section's opening: an eyebrow, the headline that carries the message, and a little more. */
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
    <div className="mx-auto max-w-[50rem] text-center">
      <Reveal>
        <p className="eyebrow text-[hsl(var(--hue-blue))]">{eyebrow}</p>
        <h2 className="headline mt-3">{headline}</h2>
      </Reveal>
      {lead && (
        <Reveal delay={80}>
          <p className="lead mx-auto mt-5 max-w-[42rem] text-ink-2">{lead}</p>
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

/** One cell of a bento grid: a paragraph that reads aloud, over a picture. */
function Tile({
  text,
  wallpaper,
  className = "",
  delay = 0,
  children,
}: {
  text: ReactNode;
  wallpaper: Wallpaper;
  className?: string;
  delay?: number;
  children: ReactNode;
}) {
  return (
    <Reveal delay={delay} className={`flex min-w-0 ${className}`}>
      <article className="tile flex min-w-0 flex-1 flex-col p-3">
        <p className="tile-text max-w-[36rem] px-5 pt-6 pb-7 sm:px-7 sm:pt-8">
          {text}
        </p>
        <Stage
          wallpaper={wallpaper}
          className="mt-auto flex min-h-[300px] items-center justify-center rounded-[22px] p-5 sm:p-8"
        >
          {children}
        </Stage>
      </article>
    </Reveal>
  );
}

function PrimaryButton(
  { href, children }: { href: string; children: ReactNode },
) {
  return (
    <Link
      href={href}
      className="press inline-flex h-12 items-center rounded-full bg-fg px-7 text-[16px] font-medium text-bg hover:opacity-85"
    >
      {children}
    </Link>
  );
}

/** A text link with a chevron, the secondary call to action. */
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
      <span
        aria-hidden
        className="transition-transform duration-200 group-hover:translate-x-0.5"
      >
        ›
      </span>
    </Link>
  );
}

/* -------------------------------------------------------------------------- */
/* Hero                                                                       */
/* -------------------------------------------------------------------------- */

function Hero() {
  return (
    <section className="pt-16 pb-24 sm:pt-24 sm:pb-32">
      <Container className="flex flex-col items-center text-center">
        <Reveal>
          <h1 className="display max-w-[19ch]">
            Your next customer isn&rsquo;t a person.
          </h1>
        </Reveal>
        <Reveal delay={80}>
          <p className="lead mt-6 max-w-[40rem] text-ink-2">
            AI agents are doing real work for people now, and they&rsquo;ll pay
            for the models, compute, and data that help them get work done.
            Varis lets them find what you&rsquo;ve built, call it, and pay for
            it. You set the price, and you get paid every time.
          </p>
        </Reveal>
        <Reveal
          delay={160}
          className="mt-9 flex flex-wrap items-center justify-center gap-x-7 gap-y-4"
        >
          <PrimaryButton href="/sign-up">Get started</PrimaryButton>
          <TextLink href={DOCS_PATH}>Read the docs</TextLink>
        </Reveal>
      </Container>

      {/* Desktop screens only: on a phone the mockup is too small to read. */}
      <Container className="mt-20 hidden sm:block">
        <Reveal delay={240}>
          {
            /* The screen is bigger than its stage, as a real screenshot is:
              the conversation stays in view and the rest runs off the edge. */
          }
          <Stage
            wallpaper="dawn"
            className="relative h-[430px] rounded-[28px] sm:h-[560px] sm:rounded-[36px] lg:h-[700px]"
          >
            <AssistantWindow className="absolute top-[19%] left-[-64%] w-[215%] sm:top-[13%] sm:left-[-28%] sm:w-[150%] lg:top-[11%] lg:left-[6%] lg:w-[100%]" />

            {/* Jordan's side: the agent spending within its limit. */}
            <BudgetWidget className="seq absolute bottom-10 left-10 z-20 hidden lg:block" />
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
          // Introduces Jordan in words, not by pointing at the hero's chat:
          // phones don't show the chat. On a larger screen, "v2.3" and the
          // name tie this back to it.
          lead="Jordan Ellis runs engineering at Brightline, a small software company. Before their team shipped v2.3, their agent bought four things from four different providers, in under a minute, for $1.65."
        />
        <div className="mt-14 grid gap-4 sm:mt-20 lg:grid-cols-6">
          <Tile
            className="lg:col-span-4"
            wallpaper="dusk"
            text={
              <>
                <strong>First, it got a second opinion.</strong>{" "}
                A security model tuned on 40,000 audited pull requests reviewed
                the release and caught an unsafe upload route, for 40 cents.
              </>
            }
          >
            <ReviewFindings />
          </Tile>
          <Tile
            className="lg:col-span-2"
            wallpaper="mint"
            delay={80}
            text={
              <>
                <strong>Then it checked the dependencies.</strong>{" "}
                A vulnerability database matched all 412 packages against every
                known advisory, for five cents.
              </>
            }
          >
            <DependencyCheck />
          </Tile>
          <Tile
            className="lg:col-span-2"
            wallpaper="dawn"
            text={
              <>
                <strong>It read up on a slowdown.</strong>{" "}
                A chapter from a CUDA performance handbook explained why one
                kernel had got slower, for 30 cents.
              </>
            }
          >
            <HandbookPage />
          </Tile>
          <Tile
            className="lg:col-span-4"
            wallpaper="ocean"
            delay={80}
            text={
              <>
                <strong>And it ran the tests on real hardware.</strong>{" "}
                A GPU provider ran all 148 kernel tests on an H100 in 21
                seconds, for 90 cents. Nobody had to rent a machine by the hour.
              </>
            }
          >
            <GpuRun />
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
    line:
      "Use the SDK to define services and verify signed requests from agents.",
  },
  {
    number: "1",
    label: "command",
    // "Disable", not "deprecate": a service's status is draft, published,
    // or disabled (ServiceStatus in @usevaris/sdk).
    line: "Publish, update, and disable services without leaving your IDE.",
  },
  {
    number: "0",
    label: "schemas to write",
    line:
      "Your TypeScript types become the JSON Schemas that agents call against.",
  },
];

function ThreeLines() {
  return (
    <section className="pb-24 sm:pb-36">
      <Container>
        <SectionIntro
          eyebrow="For developers"
          headline="Three lines of code. One command."
          lead="That security review ordered by Jordan came from Sentinel Labs, who host their own model. All they changed to sell it to agents were three lines of code in a route they already had, and one command to publish it."
        />

        <Reveal className="mt-14 sm:mt-20">
          <Stage
            wallpaper="dusk"
            className="relative h-[420px] rounded-[28px] sm:h-[600px] sm:rounded-[36px] lg:h-[760px]"
          >
            <EditorWindow className="absolute top-[8%] left-[-50%] w-[220%] sm:left-[-14%] sm:w-[130%] lg:top-[7%] lg:left-[5%] lg:w-[100%]" />
          </Stage>
        </Reveal>

        <div className="mx-auto mt-16 grid max-w-[64rem] gap-10 text-center sm:mt-20 sm:grid-cols-3">
          {COUNTS.map((count, i) => (
            <Reveal key={count.label} delay={i * 80}>
              <p className="text-[clamp(3rem,6vw,4.5rem)] leading-none font-medium tracking-[-0.05em] tabular-nums">
                {count.number}
              </p>
              <p className="mt-2 text-[17px] font-medium">{count.label}</p>
              <p className="mx-auto mt-2 max-w-[18rem] text-[15px] leading-relaxed text-ink-2">
                {count.line}
              </p>
            </Reveal>
          ))}
        </div>

        <Reveal className="mx-auto mt-14 max-w-[50rem]">
          <aside className="info-callout flex gap-3.5 rounded-[20px] p-5 sm:p-6">
            <Info
              aria-hidden
              className="mt-0.5 size-5 shrink-0 text-[hsl(var(--hue-blue))]"
              strokeWidth={2}
            />
            <div>
              <p className="text-[15px] leading-relaxed">
                More SDKs coming soon. For now, you can write{" "}
                <code className="font-mono">varis.json</code>{" "}
                by hand and publish it with the CLI or{" "}
                <code className="font-mono">curl</code>.
              </p>

              <TextLink
                href={`${DOCS_PATH}/sdks/other-languages`}
                className="mt-2 text-[15px]"
              >
                Read the doc
              </TextLink>
            </div>
          </aside>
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
          headline="Varis handled everything between the question and the payout."
          lead="Sentinel's model kept running on Sentinel's own servers. Here's what happened between Jordan's agent asking for a review and Sentinel getting paid for it."
        />
        <div className="mt-14 grid gap-4 sm:mt-20 lg:grid-cols-6">
          <Tile
            className="lg:col-span-2"
            wallpaper="mint"
            text={
              <>
                <strong>The agent found the service on its own.</strong>{" "}
                It searched Varis for a security review and saw every price
                before it called anything.
              </>
            }
          >
            <SearchResults />
          </Tile>
          <Tile
            className="lg:col-span-4"
            wallpaper="dusk"
            delay={80}
            text={
              <>
                <strong>The request arrived signed.</strong>{" "}
                Varis signed the call to Sentinel&rsquo;s server with Ed25519,
                body and all, and one line in their handler checked it before
                the model saw a single line of code.
              </>
            }
          >
            <SignedRequest />
          </Tile>
          <Tile
            className="lg:col-span-3"
            wallpaper="dawn"
            text={
              <>
                <strong>Jordan had already set its budget.</strong>{" "}
                When they connected the agent, they chose what it could spend
                per call and per day, and Varis held it to that.
              </>
            }
          >
            <ConsentSheet />
          </Tile>
          <Tile
            className="lg:col-span-3"
            wallpaper="ocean"
            delay={80}
            text={
              <>
                <strong>A broken answer cost nothing.</strong>{" "}
                One GPU provider sent back results that didn&rsquo;t match its
                own output schema. Varis counted that as a failed delivery, so
                the 85 cents held for it went straight back, and the agent tried
                another. Every step is written to an append-only ledger.
              </>
            }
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
              <p className="eyebrow text-[hsl(var(--hue-blue))]">
                For people running agents
              </p>
              {
                /* A step below the section headlines: this one shares its tile
                  with a picture, so it gets half the width. */
              }
              <h2 className="headline mt-3 text-[clamp(1.875rem,3vw,2.625rem)]!">
                Your agent connects from the AI you already use.
              </h2>
              <p className="lead mt-5 text-ink-2">
                Jordan&rsquo;s agent runs in Claude. Yours might run in ChatGPT,
                Cursor, VS Code, or any other client that supports MCP with
                OAuth. Paste one URL, sign in, and give it a budget instead of
                your card.
              </p>
              <div className="mt-8 flex max-w-[26rem] items-center gap-2 rounded-[14px] bg-bg py-1.5 pr-1.5 pl-4">
                <code className="min-w-0 flex-1 truncate font-mono text-[14px]">
                  {MCP_URL}
                </code>
                <CopyButton text={MCP_URL} />
              </div>
              <TextLink
                href={`${DOCS_PATH}/use/connect-an-assistant`}
                className="mt-6 self-start"
              >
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
                  <li
                    key={client}
                    className="glass rounded-full text-[14px] font-medium"
                  >
                    <Reveal delay={200 + i * 70} className="px-4 py-2">
                      {client}
                    </Reveal>
                  </li>
                ))}
                <li className="rounded-full px-2 py-2 text-[14px] font-medium text-fg/70">
                  and more
                </li>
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
          headline="Micropayments add up fast, on our zero-cost rail."
          lead="You price each service in dollars, from a cent up, or make it free. Agents pay from balances they've topped up, so there's nothing to invoice, and what you earn is paid out to your bank every month."
        />
        {/* Not on phones: a dashboard shrunk to a phone's width can't be read. */}
        <Reveal className="mt-20 hidden sm:block">
          <Stage
            wallpaper="ember"
            className="relative h-[420px] rounded-[28px] sm:h-[560px] sm:rounded-[36px] lg:h-[700px]"
          >
            <DashboardWindow className="absolute top-[8%] left-[-60%] w-[230%] sm:left-[-16%] sm:w-[140%] lg:top-[12%] lg:left-[4%] lg:w-[96%]" />
          </Stage>
        </Reveal>
        <Reveal className="mt-10 text-center">
          <TextLink href={`${DOCS_PATH}/quickstart/publish`}>
            Publish your first service
          </TextLink>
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
    line:
      "Go from an empty project to a priced, live service in about three minutes.",
    href: `${DOCS_PATH}/quickstart/publish`,
  },
  {
    title: "Connect an agent",
    line:
      "Hook up your AI client or your own agent, and make its first paid call.",
    href: `${DOCS_PATH}/quickstart/agent`,
  },
  {
    title: "TypeScript SDK",
    line: "Declare your services and verify requests with @usevaris/sdk.",
    href: `${DOCS_PATH}/sdks/typescript`,
  },
  {
    title: "CLI",
    line:
      "Install it on macOS, Linux, or Windows, then test and publish from your terminal.",
    href: `${DOCS_PATH}/cli/install`,
  },
  {
    title: "API reference",
    line: "Every endpoint, and the credential each one expects.",
    href: `${DOCS_PATH}/reference`,
  },
  {
    title: "For coding agents",
    line:
      "The whole docs as one text file, ready to hand to Claude Code or Cursor.",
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
                  <span className="text-[18px] font-medium tracking-[-0.012em]">
                    {doc.title}
                  </span>
                  <ArrowUpRight
                    aria-hidden
                    className="size-5 text-ink-3 transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg"
                  />
                </span>
                <span className="mt-2 text-[15px] leading-relaxed text-ink-2">
                  {doc.line}
                </span>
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
    line:
      "TypeScript has an SDK today, and any language can already publish with a hand-written varis.json.",
  },
  {
    title: "Prices below a cent.",
    line:
      "Down to a tenth of a cent, so even the smallest jobs are worth selling.",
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
          lead="Jordan's team didn't book a security audit or rent a GPU for the day. Their agent bought exactly what the release needed, for $1.65, and four providers got paid for work they'd already built. That will happen billions of times a day, and anyone with something useful to sell, wherever they are, should be able to earn from it. That's what Varis is for."
        />
        <div className="mt-14 grid gap-4 sm:mt-20 sm:grid-cols-3">
          {NEXT.map((item, i) => (
            <Reveal key={item.title} delay={i * 80} className="flex">
              <div className="tile flex-1 p-7">
                <h3 className="text-[18px] font-medium tracking-[-0.012em]">
                  {item.title}
                </h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
                  {item.line}
                </p>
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
            className="rounded-[28px] px-4 py-16 sm:rounded-[36px] sm:px-12 sm:py-24 lg:px-20 lg:py-28"
          >
            {/* The full width of the stage, inside a generous margin. */}
            <div className="glass flex w-full flex-col items-center rounded-[32px] px-6 py-14 text-center sm:px-12 sm:py-20">
              <h2 className="headline">
                Put your first service in front of agents today.
              </h2>
              <p className="lead mt-5 max-w-[30rem] text-fg/70">
                Sign up and you&rsquo;ll get $5 in credits, so you can try it
                from the agent&rsquo;s side too.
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
