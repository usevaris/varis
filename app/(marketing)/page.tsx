import type { Metadata } from "next";
import { Cell, GridField, Label, Mark, Section } from "./_components/grid";
import { CodeTabs } from "./_components/code-tabs";
import { WaitlistForm } from "./_components/waitlist-form";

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
      <Waitlist />
    </main>
  );
}

/* -------------------------------------------------------------------------- */

// The real install commands, from the varis-cli README: Homebrew on macOS
// and Linux (the tap's formula ships both), Scoop on Windows.
const CLI_INSTALL = [
  {
    id: "macos",
    label: "macOS",
    code: `$ brew install usevaris/tap/varis`,
  },
  {
    id: "linux",
    label: "Linux",
    code: `$ brew install usevaris/tap/varis`,
  },
  {
    id: "windows",
    label: "Windows",
    code: `$ scoop bucket add varis https://github.com/usevaris/scoop-bucket
$ scoop install varis/varis`,
  },
];

// The SDK README's example: one define call next to the route it describes.
const SDK_EXAMPLES = [
  {
    id: "typescript",
    label: "TypeScript",
    code: `// npm install @usevaris/sdk

import { Varis } from "@usevaris/sdk";

type Weather = { max_temp: number; min_temp: number };

const varis = new Varis();

varis.services.define<{ city: string }, Weather>({
  slug: "weather",
  name: "Weather Lookup",
  description: "The temperature range for any city.",
  service_type: "data",
  categories: ["science", "environment", "datasets"],
  path: "/weather",
  price_cents: 10,
});`,
  },
];

function Hero() {
  return (
    <Section className="overflow-hidden">
      <GridField fade="hero" />
      <Mark className="top-full left-0" />
      <Mark className="top-full left-full" />

      <div className="relative grid lg:grid-cols-12">
        <div className="px-6 py-16 sm:px-10 sm:py-24 lg:col-span-7 lg:py-28">
          <span className="inline-flex items-center gap-2.5 border border-line px-3 py-1.5 font-mono text-[11px] tracking-[0.12em] text-fg/50 uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            Waitlist open
          </span>

          <h1 className="mt-8 max-w-2xl text-[2.75rem] leading-[1.02] font-medium tracking-[-0.03em] text-balance sm:text-6xl lg:text-[4.25rem]">
            Your next customer isn&rsquo;t a person.
          </h1>

          <p className="mt-7 max-w-lg text-[16px] leading-relaxed text-fg/65">
            Varis is the marketplace for autonomous agents to find the services
            they need to get work done. List a service, set a price, and get
            paid for every request an agent makes to your servers.
          </p>

          <WaitlistForm className="mt-10 max-w-md" />
          <p className="mt-3 font-mono text-[13px] text-fg/40">
            One email now, and one more when we launch. Nothing else.
          </p>
        </div>

        {
          /* No column of its own: two cards on the page, each a thing to
            use rather than a panel to read. */
        }
        <div className="relative flex min-w-0 flex-col justify-center gap-5 px-6 pb-16 sm:px-10 lg:col-span-5 lg:py-20 lg:pr-10 lg:pl-0">
          <CodeTabs title="Install Varis CLI" tabs={CLI_INSTALL} detectOs />
          <CodeTabs title="Use Varis SDK" tabs={SDK_EXAMPLES} />
        </div>
      </div>
    </Section>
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

/* -------------------------------------------------------------------------- */

function Waitlist() {
  return (
    <Section id="waitlist" className="scroll-mt-16 overflow-hidden">
      <GridField fade="center" />
      <Mark className="top-0 left-0" />
      <Mark className="top-0 left-full" />

      <div className="relative flex flex-col items-center px-6 py-24 text-center sm:px-10 lg:py-32">
        <Label>Early access</Label>
        <h2 className="mt-6 max-w-xl text-4xl leading-[1.04] font-medium tracking-[-0.035em] text-balance sm:text-[3.25rem]">
          Be listed before they come looking.
        </h2>
        <p className="mt-6 max-w-md text-[15px] leading-relaxed text-fg/65">
          We are taking on the first providers by hand. Leave an address and
          we&rsquo;ll ping you when it&rsquo;s live.
        </p>
        <WaitlistForm className="mt-10 w-full max-w-md text-left" />
      
      </div>
    </Section>
  );
}
