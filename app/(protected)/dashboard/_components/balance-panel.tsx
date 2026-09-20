"use client";

import { AlertTriangle } from "lucide-react";
import { balanceQuery } from "@/lib/queries/dashboard";
import { LOW_BALANCE_CREDITS } from "@/lib/constants";
import { formatCredits } from "@/lib/money";
import {
  Section,
  SectionError,
  StatCard,
  StatCardSkeleton,
} from "./stat-card";

// Balance is the one thing every owner sees, consumer or provider. Held
// credits only appear when there are any: a permanent "$0.00 held" row teaches
// people to ignore the number, and it is worth noticing on the day it is not
// zero.

export function BalancePanel() {
  const { data, isPending, isError } = balanceQuery();

  if (isError) {
    return (
      <Section title="Balance">
        <SectionError>Could not load your balance.</SectionError>
      </Section>
    );
  }

  if (isPending) {
    return (
      <Section title="Balance">
        <div className="grid gap-3 sm:grid-cols-2">
          <StatCardSkeleton count={2} />
        </div>
      </Section>
    );
  }

  const low = data.available_credits < LOW_BALANCE_CREDITS;

  return (
    <Section title="Balance">
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard
          label="Available credits"
          value={formatCredits(data.available_credits)}
          emphasis
          hint="Spendable now. Credits held for calls in progress are already taken out."
        />
        {data.held_credits > 0 && (
          <StatCard
            label="Held"
            value={formatCredits(data.held_credits)}
            hint="Reserved for calls in progress. Released if a call fails."
          />
        )}
      </div>

      {low && <LowBalanceWarning available={data.available_credits} />}
    </Section>
  );
}

function LowBalanceWarning({ available }: { available: number }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4">
      <AlertTriangle
        size={16}
        className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-500"
      />
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">Your balance is running low</p>
        <p className="text-xs text-fg/70">
          {formatCredits(available)} left, under the{" "}
          {formatCredits(LOW_BALANCE_CREDITS)} mark. Once it reaches zero your
          agents stop being able to invoke paid services.
        </p>
        {/* Not a link: top-ups are not built, and sending someone to a page
            that does not exist is worse than saying so here. */}
        <p className="mt-1 text-xs font-medium text-fg/50">
          Top-ups coming soon
        </p>
      </div>
    </div>
  );
}
