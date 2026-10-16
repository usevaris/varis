import type { Metadata } from "next";
import Link from "next/link";
import { DOCS_PATH } from "@/lib/constants";
import { CallTrace } from "./_components/call-trace";
import { Container } from "./_components/container";
import { Reveal } from "./_components/reveal";

export const metadata: Metadata = {
  title: { absolute: "Varis — Sell to agents, everywhere." },
  description:
    "A marketplace for autonomous agents to buy the services. List something you already run, set a price, and get paid by the call.",
};

export default function Home() {
  return (
    <main className="flex-1">
      <Hero />
      <UseCases />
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
