"use client";

import { useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { Button } from "@/app/_shared/components/button";
import { TopUpModal } from "./top-up-modal";
import { balanceQuery } from "@/lib/queries/dashboard";
import { LOW_BALANCE_CREDITS } from "@/lib/constants";
import { formatCredits } from "@/lib/money";
import { Section, SectionError, StatCard, StatCardSkeleton } from "./stat-card";
import {
  PayoutsStatusBadge,
  useOpenEarningsPanel,
  usePayoutsStatus,
} from "./payouts-status";

// Balance is the one thing every owner sees, consumer or provider. Held
// credits only appear when there are any: a permanent "$0.00 held" row teaches
// people to ignore the number, and it is worth noticing on the day it is not
// zero.

export function BalancePanel() {
  const { data, isPending, isError } = balanceQuery();
  const [topUpOpen, setTopUpOpen] = useState(false);
  const payouts = usePayoutsStatus();
  const openEarnings = useOpenEarningsPanel();

  if (isError) {
    return (
      <Section title="Balance">
        <SectionError>Could not load your balance.</SectionError>
      </Section>
    );
  }

  if (isPending) {
    return (
      <Section>
        <div className="grid gap-4 sm:grid-cols-2">
          <StatCardSkeleton count={2} />
        </div>
      </Section>
    );
  }

  const low = data.available_credits < LOW_BALANCE_CREDITS;

  return (
    <Section>
      {low && <LowBalanceWarning available={data.available_credits} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          label="Available credits"
          value={formatCredits(data.available_credits)}
          emphasis
          hint="Spendable now"
          action={
            <Button
              variant="secondary"
              onClick={() => setTopUpOpen(true)}
              className="-mt-1 -mr-1 pr-3! pl-2.5! bg-fg/2 py-2! text-xs spectrum-border"
            >
              <Plus size={14} />
              Top up
            </Button>
          }
        />
        <StatCard
          label="Earnings"
          value={formatCredits(data.available_earnings)}
          emphasis
          action={payouts.isSuccess
            ? <PayoutsStatusBadge status={payouts.data} />
            : undefined}
          hint={
            <span className="flex mt-1 items-center gap-2">
              Paid out monthly
            </span>
          }
          onClick={openEarnings}
        />
      </div>
      <TopUpModal open={topUpOpen} onClose={() => setTopUpOpen(false)} />
    </Section>
  );
}

function LowBalanceWarning({ available }: { available: number }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4">
      <AlertTriangle
        size={16}
        className="shrink-0 text-amber-600 dark:text-amber-500"
      />

      <p>
        <span className="text-sm font-medium">
          {available === 0
            ? "Credit balance is low."
            : "Credit balance is running low."}
        </span>
        <span className="text-sm ml-2 text-fg/70">
          {available === 0
            ? "Your agents can not invoke paid services."
            : "Once it reaches zero your agents stop being able to invoke paid services."}
        </span>
      </p>
    </div>
  );
}
