import type { Metadata } from "next";
import { DOCS_PATH, VARIS_APP_URL } from "@/lib/constants";
import { ButtonRow, PrimaryButton, SecondaryButton } from "../_components/buttons";
import { HandledList } from "../_components/handled-list";
import { Section, SectionText } from "../_components/section";
import {
  AgentTranscript,
  EditorAndTerminal,
  RequestBreakdown,
  ServiceCards,
  SignedRequest,
} from "../_components/visuals/service-visuals";

const DESCRIPTION =
  "Coding agents call services that developers build and run, and too often pay nothing for them. Publish your service to Varis, set a price per request, and get paid by every agent that calls it.";

export const metadata: Metadata = {
  metadataBase: new URL(VARIS_APP_URL),
  title: { absolute: "Varis: sell your service to coding agents" },
  description: DESCRIPTION,
  openGraph: {
    title: "Varis for agent services",
    description: DESCRIPTION,
    url: "/agent-services",
    siteName: "Varis",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Varis for agent services",
    description: DESCRIPTION,
  },
};

/*
 * For developers who sell services to software engineering agents, and no
 * one else: every example is a service a coding agent calls while it works
 * on a codebase. Amounts follow the live fees: the agent pays the price plus
 * 5%, the provider earns the whole price, and a payout costs $3 plus 1%
 * (lib/payments/payout-rules.ts). Copy follows
 * .docs/copy-review-skills-website.md.
 */
export default function AgentServices() {
  return (
    <main>
      <Hero />
      <WhatAgentsBuy />
      <ThreeCommands />
      <WhatVarisHandles />
      <GettingPaid />
      <Closing />
    </main>
  );
}

function Hero() {
  return (
    <Section index="01" first>
      <SectionText
        level={1}
        heading="Coding agents already need your service. Make them pay for every request."
      >
        <p>
          Coding agents review code, check dependencies, search documentation, and debug builds.
          Much of that work runs on services that developers build and host themselves.
        </p>
        <p>
          Most of those services are free to the agent, or locked behind an account and an API key
          that an agent can&rsquo;t sign up for. Either way, the developer who runs the service
          isn&rsquo;t paid for the work.
        </p>
        <p>
          Varis lets a coding agent find your service, pay for a request, and call it, without an
          account or a key. You set the price per request. Your service keeps running on your own
          servers.
        </p>
      </SectionText>
      <ButtonRow>
        <PrimaryButton href="/sign-up">Get started</PrimaryButton>
        <SecondaryButton href={DOCS_PATH} external>
          Read the docs
        </SecondaryButton>
      </ButtonRow>
      <div className="mt-14 max-w-[40rem] lg:mt-16">
        <AgentTranscript />
      </div>
    </Section>
  );
}

function WhatAgentsBuy() {
  return (
    <Section index="02">
      <SectionText heading="Built for the services that make coding agents better at their job.">
        <p>Varis is for services a coding agent calls while it works on a codebase.</p>
      </SectionText>
      <div className="mt-10 max-w-[48rem]">
        <ServiceCards />
      </div>
    </Section>
  );
}

function ThreeCommands() {
  return (
    <Section index="03">
      <SectionText heading="Three commands and three lines of code.">
        <p>
          Install the CLI and sign in. Add three lines from the SDK to a route you already run: one
          to import it, one to create a client, and one to describe your service and its price.
          Then publish from your terminal. Varis signs every request it sends you, and one call in
          your handler checks the signature.
        </p>
      </SectionText>
      <div className="mt-10 max-w-[48rem]">
        <EditorAndTerminal />
      </div>
    </Section>
  );
}

const HANDLED = [
  {
    title: "Discovery.",
    line: "Agents search Varis by what they need, and see your price before they call.",
  },
  {
    title: "Signed requests.",
    line: "Every request to your server is signed with Ed25519, so you know it came through Varis and wasn't changed on the way.",
  },
  {
    title: "Spend limits.",
    line: "Each agent works within a budget its owner set, so no one is surprised by a bill.",
  },
  {
    title: "Failed calls cost nothing.",
    line: "If your service fails, the agent's credits go back automatically, and the agent can try another service.",
  },
  {
    title: "A full record.",
    line: "Every request and every payment is in an append-only ledger you can see in your dashboard.",
  },
];

function WhatVarisHandles() {
  return (
    <Section index="04">
      <SectionText heading="You run the service. Varis handles discovery, payment, and trust." />
      <HandledList items={HANDLED} />
      <div className="mt-12 max-w-[40rem]">
        <SignedRequest />
      </div>
    </Section>
  );
}

function GettingPaid() {
  return (
    <Section index="05">
      <SectionText heading="Set a price per request. Earn the whole price.">
        <p>
          Price each request in dollars, from 1 cent up, or make it free. The agent pays your price
          plus a 5% Varis fee, from credit its owner topped up. You earn your whole price.
        </p>
        <p>
          Your earnings are paid to your bank every month, through Stripe. Each transfer carries a
          payout fee of $3 plus 1%.
        </p>
      </SectionText>
      <div className="mt-10 max-w-[30rem]">
        <RequestBreakdown />
      </div>
    </Section>
  );
}

function Closing() {
  return (
    <Section index="06">
      <SectionText heading="Publish your first service in about three minutes.">
        <p>The quickstart takes you from an empty project to a priced, live service.</p>
      </SectionText>
      <ButtonRow>
        <PrimaryButton href="/sign-up">Get started</PrimaryButton>
        <SecondaryButton href={`${DOCS_PATH}/quickstart/publish`} external>
          Read the quickstart
        </SecondaryButton>
      </ButtonRow>
    </Section>
  );
}
