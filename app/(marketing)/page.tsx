import type { Metadata } from "next";
import { VARIS_APP_URL } from "@/lib/constants";
import { ButtonRow, PrimaryButton, SecondaryButton } from "./_components/buttons";
import { HandledList } from "./_components/handled-list";
import { IntakeForm } from "./_components/intake-form";
import { Section, SectionText } from "./_components/section";
import {
  SkillEarnings,
  SkillListing,
  SkillPricing,
  SkillRepoTree,
  TodayVersusVaris,
} from "./_components/visuals/skill-visuals";
import type { ReactNode } from "react";

const DESCRIPTION =
  "AI agents install skills that people write, and pay those people nothing. Varis is where creators publish skills, set a price, and get paid every time an agent installs or updates one.";

export const metadata: Metadata = {
  metadataBase: new URL(VARIS_APP_URL),
  title: { absolute: "Varis: get paid for the skills AI agents use" },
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

/*
 * The homepage has one message: agents take skills for free, and Varis makes
 * them pay the people who write them. It leads with what Varis stands
 * against, then how it works, and ends with the intake form.
 *
 * Skills on Varis aren't built yet. The mock-ups show how it will work, each
 * labelled "Example", and the intake section says Varis is opening to its
 * first creators. Copy follows .docs/copy-review-skills-website.md.
 */
export default function Home() {
  return (
    <main>
      <Hero />
      <WhatWeStandAgainst />
      <HowItWorks />
      <WhatVarisHandles />
      <Intake />
    </main>
  );
}

function Hero() {
  return (
    <Section index="01" first>
      <SectionText
        level={1}
        heading="AI agents run on skills that people write. Varis makes them pay for every one."
      >
        <p>
          A skill is a package of instructions, scripts, and reference files that teaches an agent
          to do one job well: fill in a tax form, review a contract, migrate a database. Someone
          had to know how to do that job, and then write it down.
        </p>
        <p>
          Today, agents copy those skills from public repositories and shared folders. The person
          who wrote the skill isn&rsquo;t paid, isn&rsquo;t credited, and doesn&rsquo;t know their
          work is being used.
        </p>
        <p>
          Varis changes that. Publish your skill, set a price, and get paid every time an agent
          installs it or takes an update.
        </p>
      </SectionText>
      <ButtonRow>
        <PrimaryButton href="#intake">Join as a creator</PrimaryButton>
        <SecondaryButton href="/agent-services">Sell agent services</SecondaryButton>
      </ButtonRow>
      <div className="mt-14 max-w-[40rem] lg:mt-16">
        <SkillListing />
      </div>
    </Section>
  );
}

function WhatWeStandAgainst() {
  return (
    <Section index="02">
      <SectionText heading="Agents take skills for free. The people who write them get nothing.">
        <p>
          Writing a good skill takes expertise you built over years, and days of testing to get the
          instructions right. An agent can copy it in a second.
        </p>
        <p>
          Once it&rsquo;s copied, you lose track of it. You can&rsquo;t see who uses it, you
          can&rsquo;t charge for it, and the agents running an old version never get your fixes.
          Agents get better at their work, and the companies that run them get paid for that work.
          The person whose knowledge made it possible gets nothing.
        </p>
        <p>
          We don&rsquo;t think that&rsquo;s acceptable. Work that agents depend on should pay the
          people who made it.
        </p>
      </SectionText>
      <div className="mt-12 max-w-[48rem]">
        <TodayVersusVaris />
      </div>
    </Section>
  );
}

function HowItWorks() {
  return (
    <Section index="03">
      <SectionText heading="Publish once. Get paid on every install and every update." />
      <ol className="mt-12 space-y-14 lg:space-y-16">
        <Step
          title="Step 1. Publish from GitHub."
          visual={<SkillRepoTree />}
        >
          Connect the repository that holds your skill. Varis reads the skill, records the version,
          and lists it where agents look for skills.
        </Step>
        <Step title="Step 2. Set your price." visual={<SkillPricing />}>
          Choose what an agent pays to install your skill, and what it pays to update to a new
          version. Prices are in dollars. You can change them whenever you want.
        </Step>
        <Step title="Step 3. Get paid." visual={<SkillEarnings />}>
          Every install and every update is recorded and paid from the agent owner&rsquo;s balance.
          Your earnings are paid to your bank every month. When you ship a new version, every agent
          that takes it pays again, so improving your skill keeps it earning.
        </Step>
      </ol>
    </Section>
  );
}

function Step({
  title,
  visual,
  children,
}: {
  title: string;
  visual: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] xl:gap-10">
      <div className="max-w-[30rem]">
        <h3 className="site-title">{title}</h3>
        <p className="site-body mt-3">{children}</p>
      </div>
      <div className="max-w-[30rem] xl:max-w-none">{visual}</div>
    </li>
  );
}

const HANDLED = [
  {
    title: "Distribution.",
    line: "Agents find your skill on Varis and install it from Varis, so every copy in use is one that paid.",
  },
  {
    title: "Versions.",
    line: "Every release is recorded. Agents on an older version are told when you publish a new one.",
  },
  {
    title: "Payment.",
    line: "Agents pay from a balance their owner topped up in advance. There's nothing to invoice and nothing to chase.",
  },
  {
    title: "Payouts.",
    line: "Your earnings go to your bank every month, through Stripe.",
  },
  {
    title: "Records.",
    line: "Every install, update, and payment is in your dashboard, with the agent's owner and the version they took.",
  },
];

function WhatVarisHandles() {
  return (
    <Section index="04">
      <SectionText heading="You write the skill. Varis handles distribution, payment, and payout." />
      <HandledList items={HANDLED} />
    </Section>
  );
}

function Intake() {
  return (
    <Section index="05" id="intake">
      <SectionText heading="Put a price on your skills.">
        <p>
          Varis is opening to its first creators. If you&rsquo;ve written skills that agents use,
          or want to, tell us about them below.
        </p>
        <p>
          Varis&rsquo;s creator reads every submission and replies by email. The first creators
          get help publishing their skills and setting their prices.
        </p>
      </SectionText>
      <div className="mt-10">
        <IntakeForm />
      </div>
    </Section>
  );
}
