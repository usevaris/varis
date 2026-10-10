import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CheckCircle2, Clock, Link2Off } from "lucide-react";
import { formatCredits } from "@/lib/money";
import { readFundingPage } from "@/lib/payments/top-up";
import { hitRateLimit, ipSubject } from "@/lib/rate-limit";
import { headers } from "next/headers";
import { FundForm } from "./_components/fund-form";
import Image from "next/image";

// /fund/<token>: where an agent's funding link lands.
//
// An agent that runs out of credits gets this link in its insufficient-funds
// error and shows it to its human, who is usually not signed in. The token
// names the owner to fund and expires after 30 minutes. Payment always goes
// through guest Checkout, so nobody holding the link can see or charge the
// owner's saved cards.
//
// Limited per IP ("fundPage" in lib/rate-limit.ts). A page can't answer 429,
// so a visitor over the limit sees a notice instead.

export const metadata: Metadata = {
  title: "Add funds | Varis",
  // A link that moves money: keep it out of search and out of Referer
  // headers on the way to Stripe.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function FundPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const limit = await hitRateLimit("fundPage", ipSubject(await headers()));
  if (!limit.allowed) {
    return (
      <Notice icon={<Clock className="h-6 w-6 text-fg/50" />}>
        <h1 className="text-xl font-semibold">Too many requests</h1>
        <p className="mt-2 text-sm text-fg/60">
          Wait {limit.retryAfterSeconds} seconds, then reload this page.
        </p>
      </Notice>
    );
  }

  const { token } = await params;
  const { paid } = await searchParams;
  const page = await readFundingPage(token);

  // Back from a successful Checkout. Thank them even if the link has expired
  // since: they started in time, and the money is on its way.
  if (paid === "1" && page.status !== "invalid") {
    return (
      <Notice icon={<CheckCircle2 className="h-6 w-6 text-blue-500" />}>
        <h1 className="text-xl font-semibold">Payment received</h1>
        <p className="mt-2 text-sm text-fg/60">
          {page.ownerName}&apos;s balance updates within a few seconds, and the
          agent can try its task again. You can close this page.
        </p>
      </Notice>
    );
  }

  if (page.status === "invalid") {
    return (
      <Notice icon={<Link2Off className="h-6 w-6 text-fg/50" />}>
        <h1 className="text-xl font-semibold">This link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-fg/60">
          Check that you copied all of it, or ask the agent for a new one.
        </p>
      </Notice>
    );
  }

  if (page.status === "expired") {
    return (
      <Notice icon={<Clock className="h-6 w-6 text-fg/50" />}>
        <h1 className="text-xl font-semibold">This link has expired</h1>
        <p className="mt-2 text-sm text-fg/60">
          Funding links work for 30 minutes. Ask the agent to try its task
          again, and it will get a fresh link for {page.ownerName}.
        </p>
      </Notice>
    );
  }

  const { minutesLeft } = page;

  return (
    <Shell>
      <h1 className="text-xl font-semibold">Add funds to {page.ownerName}</h1>
      <p className="mt-1.5 text-sm text-fg/60">
        {page.shortfallCredits > 0
          ? `An agent working for ${page.ownerName} needs ${
            formatCredits(page.shortfallCredits)
          } more to finish a task. `
          : `An agent working for ${page.ownerName} has run out of funds. `}
        Agents spend these funds on the services they call.
      </p>

      <FundForm token={token} suggestedCents={page.suggestedCents} />

      <p className="mt-6 text-center text-xs text-fg/50">
        Paid securely through Stripe. Varis never sees your card. This link
        expires in {minutesLeft} minute{minutesLeft === 1 ? "" : "s"}.
      </p>
    </Shell>
  );
}

/** The page frame: Varis above a card with the modal's aurora behind it. */
function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-bg px-4 py-16">
      <Image
        className="mb-10 dark:invert"
        height={40}
        width={40}
        alt="Varis logo"
        src="/varis_icon.svg"
      />
      <div className="relative isolate w-full max-w-md">
        <div aria-hidden="true" className="modal-aurora" />
        <div className="spectrum-border w-full rounded-3xl bg-bg px-8 pt-8 pb-8 shadow-xl sm:px-10">
          {children}
        </div>
      </div>
    </main>
  );
}

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <Shell>
      <div className="flex flex-col items-center text-center">
        <div className="mb-4">{icon}</div>
        {children}
      </div>
    </Shell>
  );
}
