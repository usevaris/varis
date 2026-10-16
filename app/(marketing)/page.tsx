import type { Metadata } from "next";
import Link from "next/link";
import { DOCS_PATH } from "@/lib/constants";
import { CallTrace } from "./_components/call-trace";
import { Container } from "./_components/container";
import { Reveal } from "./_components/reveal";
import { Cell, Label, Section } from "./_components/grid";

export const metadata: Metadata = {
  title: { absolute: "Varis — Sell to agents, everywhere." },
  description:
    "A marketplace for autonomous agents to buy the services. List something you already run, set a price, and get paid by the call.",
};

export default function Home() {
  return (
    <main className="flex-1">
      <Hero />
      <WhatYouSell />
      <WhyNow />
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

const SELLABLE = [
  {
    title: "The API you already run",
    line: "If it answers over the internet, it can earn.",
  },
  {
    title: "Your data",
    line: "Sell a query instead of negotiating a contract.",
  },
  {
    title: "Your tools",
    line: "The functions agents already reach for, with a price attached.",
  },
  {
    title: "The work in between",
    line: "Jobs too small to invoice are worth selling by the call.",
  },
];

function WhatYouSell() {
  return (
    <Section>
      <div className="grid lg:grid-cols-12">
        <div className="px-6 py-14 sm:px-10 lg:col-span-5 lg:py-20">
          <Label index="01">What you sell</Label>
          <h2 className="mt-6 max-w-sm text-3xl leading-[1.08] font-medium tracking-[-0.03em] text-balance sm:text-[2.5rem]">
            If an agent would pay for it, list it.
          </h2>
          <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-fg/65">
            A listing is a price on something you already run. Varis brings the
            buyers, checks who they are, and makes sure the money arrives.
          </p>
        </div>

        <div className="grid border-t border-line sm:grid-cols-2 lg:col-span-7 lg:border-t-0 lg:border-l">
          {SELLABLE.map(({ title, line }) => (
            <Cell key={title} className="sm:p-7">
              <p className="text-[15px] font-medium tracking-tight">{title}</p>
              <p className="mt-2.5 text-[13.5px] leading-relaxed text-fg/60">
                {line}
              </p>
            </Cell>
          ))}
        </div>
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------- */

const WHY = [
  {
    title: "Your buyer never signs up",
    line:
      "An agent cannot complete your onboarding form, read your pricing page, or wait for a demo. It can pay for an answer.",
  },
  {
    title: "Usage is the unit",
    line:
      "One call, one price. No seats to count, no tier to negotiate, no annual commitment to defend.",
  },
  {
    title: "The decision takes milliseconds",
    line:
      "No procurement, no security questionnaire, no quarter-long cycle between interest and revenue.",
  },
  {
    title: "Distribution you do not build",
    line:
      "Every agent runtime is a channel you would otherwise have to win one developer at a time.",
  },
  {
    title: "Small work becomes sellable",
    line:
      "Work too small to bill a human for is worth listing when the buyer is a machine with a balance.",
  },
  {
    title: "You are early",
    line:
      "Agents are already spending. Most of what they will need is not listed anywhere yet.",
  },
];

function WhyNow() {
  return (
    <Section>
      <div className="px-6 py-14 sm:px-10 lg:py-16">
        <Label index="02">Why now</Label>
        <h2 className="mt-6 max-w-lg text-3xl leading-[1.08] font-medium tracking-[-0.03em] text-balance sm:text-[2.5rem]">
          Sell to agents, everywhere.
        </h2>
      </div>

      <div className="grid border-t border-line sm:grid-cols-2 lg:grid-cols-3">
        {WHY.map((item) => (
          <Cell key={item.title}>
            <p className="text-[15px] font-medium tracking-tight">
              {item.title}
            </p>
            <p className="mt-2.5 text-[13.5px] leading-relaxed text-fg/60">
              {item.line}
            </p>
          </Cell>
        ))}
      </div>
    </Section>
  );
}
