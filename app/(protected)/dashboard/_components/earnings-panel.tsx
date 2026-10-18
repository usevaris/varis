"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, Globe } from "lucide-react";
import { Badge, type BadgeTone } from "@/app/_shared/components/badge";
import { Button } from "@/app/_shared/components/button";
import { SelectField } from "@/app/_shared/components/inputs";
import { SidePanel } from "@/app/_shared/components/side-panel";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { showToast } from "@/app/_shared/components/toast";
import { balanceQuery } from "@/lib/queries/dashboard";
import { formatCredits } from "@/lib/money";
import { formatDateTime } from "@/lib/format";
import {
  isPayoutCountry,
  PAYOUT_COUNTRY_OPTIONS,
} from "@/lib/payments/payout-countries";
import type { PayoutsStatus, PayoutsSummary } from "@/lib/payments/payouts";
import {
  nextPayoutRun,
  PAYOUT_HOLD_DAYS,
  PAYOUT_MINIMUM_CREDITS,
} from "@/lib/payments/payout-rules";
import {
  continuePayoutOnboardingAction,
  openPayoutDashboardAction,
  type PayoutsActionResult,
  startPayoutOnboardingAction,
  syncPayoutsStatusAction,
} from "../actions";
import { SectionError, StatCard, StatCardSkeleton } from "./stat-card";
import {
  EARNINGS_PANEL_PARAM,
  EARNINGS_PANEL_VALUE,
  payoutsQueryKey,
  usePayouts,
} from "./payouts-status";
import Image from "next/image";

// Accrued earnings and payout verification, in a side panel over the
// dashboard, opened by ?panel=earnings. The URL is what opens it, so the
// dashboard's earnings cards link to it and Stripe returns providers straight
// into it.
//
// The two are shown apart: a provider earns from the first paid call whether
// or not Stripe has verified them, and the monthly transfer job pays them.
// Beside the accrued total: what the next run would pay, what is still held,
// when that run is, and how the last payout went.

/** The picker's choice for a country Varis can't pay out to yet. */
const OTHER_COUNTRY = "other";

export function EarningsPanel() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const open = params.get(EARNINGS_PANEL_PARAM) === EARNINGS_PANEL_VALUE;
  const failed = params.get("payouts") === "failed";

  // Shown once: drop the flag so a reload doesn't repeat it.
  useEffect(() => {
    if (!failed) return;
    showToast("error", "Could not reopen payout setup. Try again.");
    router.replace(
      `${pathname}?${EARNINGS_PANEL_PARAM}=${EARNINGS_PANEL_VALUE}`,
      {
        scroll: false,
      },
    );
  }, [failed, pathname, router]);

  return (
    <SidePanel
      open={open}
      onClose={() => router.replace(pathname, { scroll: false })}
    >
      <EarningsContent enabled={open} />
    </SidePanel>
  );
}

function EarningsContent({ enabled }: { enabled: boolean }) {
  const balance = balanceQuery();
  const payouts = usePayouts();
  const queryClient = useQueryClient();

  // While open, read the status fresh from Stripe and share it with the
  // dashboard card. Mid-onboarding, the stored one may lag the webhook.
  const synced = useQuery({
    queryKey: [...payoutsQueryKey, "synced"],
    queryFn: async () => {
      const result = await syncPayoutsStatusAction();
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    enabled,
  });
  useEffect(() => {
    if (synced.data) {
      queryClient.setQueryData<PayoutsSummary>(
        payoutsQueryKey,
        (old) => old && { ...old, status: synced.data },
      );
    }
  }, [synced.data, queryClient]);

  return (
    <div className="flex flex-col pt-6 gap-4">
      <h1 className="text-lg font-semibold">Earnings</h1>

      {balance.isError
        ? <SectionError>Could not load earnings.</SectionError>
        : balance.isPending
        ? <StatCardSkeleton count={1} />
        : (
          <StatCard
            label="Accrued earnings"
            value={formatCredits(balance.data.available_earnings)}
            action={
              <div className="flex text-xs gap-1">
                <span className="text-fg/60 font-medium">Powered by</span>
                <Image
                  width={32}
                  height={16}
                  className="dark:invert"
                  alt="Powered by Stripe"
                  src="/brands/stripe.svg"
                />
              </div>
            }
            emphasis
            hint="Paid out monthly."
          />
        )}

      {payouts.isError
        ? <SectionError>Could not load payouts.</SectionError>
        : payouts.isPending || balance.isPending
        ? <StatCardSkeleton count={2} />
        : balance.isSuccess && (
          <PayoutSchedule
            summary={payouts.data}
            accruedCredits={balance.data.available_earnings}
          />
        )}

      <div className="h-3" />
      {payouts.isPending
        ? <Skeleton className="h-40 w-full rounded-2xl" />
        : payouts.isSuccess && <PayoutsSetup status={payouts.data.status} />}
    </div>
  );
}

const LAST_PAYOUT_BADGES: Record<
  NonNullable<PayoutsSummary["lastPayout"]>["status"],
  { tone: BadgeTone; label: string }
> = {
  hold: { tone: "warning", label: "In progress" },
  settled: { tone: "positive", label: "Paid" },
  failed: { tone: "critical", label: "Failed" },
};

/**
 * What the next monthly run would pay, what is still inside the hold, when
 * the run is, and the last payout. Held is the rest of accrued, so the two
 * always add up to it.
 */
function PayoutSchedule({
  summary,
  accruedCredits,
}: {
  summary: PayoutsSummary;
  accruedCredits: number;
}) {
  const held = Math.max(0, accruedCredits - summary.transferableCredits);
  const nextRun = formatDateTime(nextPayoutRun(new Date()).toISOString(), {
    time: false,
  });
  const last = summary.lastPayout;

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <StatCard
          label="Transferable now"
          value={formatCredits(summary.transferableCredits)}
          hint={`Over ${PAYOUT_HOLD_DAYS} days old.`}
        />
        <StatCard
          label="Held"
          value={formatCredits(held)}
          hint={`Earned in the last ${PAYOUT_HOLD_DAYS} days.`}
        />
      </div>
      <p className="text-sm text-fg/60">
        Next payout on {nextRun}, if at least{" "}
        {formatCredits(PAYOUT_MINIMUM_CREDITS)}{" "}
        is transferable. Less carries over to the month after.
      </p>
      {last && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-fg/8 p-4">
          <div>
            <p className="text-xs text-fg/60">Last payout</p>
            <p className="tabular-nums font-medium">
              {formatCredits(last.credits)}{" "}
              <span className="text-sm font-normal text-fg/60">
                {formatDateTime(last.at, { time: false })}
              </span>
            </p>
            {last.status === "failed" && (
              <p className="mt-1 text-xs text-fg/60">
                It goes out again with the next payout.
              </p>
            )}
          </div>
          <Badge tone={LAST_PAYOUT_BADGES[last.status].tone}>
            {LAST_PAYOUT_BADGES[last.status].label}
          </Badge>
        </div>
      )}
    </>
  );
}

function PayoutsSetup({ status }: { status: PayoutsStatus }) {
  switch (status) {
    case "not_started":
      return <StartPayouts />;
    case "pending":
      return (
        <Block
          title="Finish setting up payouts"
          body="Stripe needs a few more details before it can pay you, or is checking the ones you gave. Your earnings keep accruing meanwhile."
        >
          <RedirectButton
            label="Continue setup"
            action={continuePayoutOnboardingAction}
          />
        </Block>
      );
    case "restricted":
      return (
        <Block title="Payouts are paused">
          <div className="flex items-start gap-3 rounded-2xl border border-red-500/20 bg-red-500/5 p-4">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-600" />
            <p className="text-sm text-fg/80">
              Stripe has paused payouts to your account. Open your account
              details to see what Stripe needs. Your earnings keep accruing and
              are paid once this is resolved.
            </p>
          </div>
          <RedirectButton
            label="Review with Stripe"
            action={continuePayoutOnboardingAction}
          />
        </Block>
      );
    case "verified":
      return (
        <Block
          title="Payouts are set up"
          body={`Earnings are paid monthly into the bank account you gave Stripe, once they reach ${
            formatCredits(PAYOUT_MINIMUM_CREDITS)
          }. Smaller amounts carry over to the next month.`}
        >
          <RedirectButton
            label="Open Stripe dashboard"
            action={openPayoutDashboardAction}
            variant="secondary"
            newTab
          />
        </Block>
      );
  }
}

function StartPayouts() {
  const [country, setCountry] = useState("");
  const unsupported = country === OTHER_COUNTRY;

  return (
    <Block title="Set up payouts">
      <SelectField
        label="Where you or your business are based"
        placeholder="Choose a country"
        wrapperClassName="mt-4"
        value={country}
        onChange={(event) => setCountry(event.target.value)}
        options={[
          ...PAYOUT_COUNTRY_OPTIONS.map(({ code, name }) => ({
            value: code,
            label: name,
          })),
          { value: OTHER_COUNTRY, label: "My country isn't listed" },
        ]}
      />

      {unsupported
        ? (
          <div className="flex items-start gap-3 rounded-2xl border border-fg/8 bg-fg/2 p-4">
            <Globe size={16} className="mt-0.5 shrink-0 text-fg/60" />
            <p className="text-sm text-fg/80">
              Payouts aren&rsquo;t available in your country yet. You can still
              publish services and earn: your earnings keep accruing, and
              we&rsquo;ll pay them out once payouts reach your country.
            </p>
          </div>
        )
        : (
          <RedirectButton
            label="Set up payouts"
            action={() => startPayoutOnboardingAction(country)}
            disabled={!isPayoutCountry(country)}
            variant="accent"
          />
        )}
    </Block>
  );
}

function Block({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="text-md font-semibold">{title}</h3>
        {body && <p className="mt-2 text-sm text-fg/60">{body}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * Calls an action that returns a Stripe URL, then goes there: in place for
 * onboarding, which returns to Varis by itself, or in a new tab for the
 * Stripe dashboard, which doesn't.
 */
function RedirectButton({
  label,
  action,
  disabled = false,
  variant = "primary",
  newTab = false,
}: {
  label: string;
  action: () => Promise<PayoutsActionResult<{ url: string }>>;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "accent";
  newTab?: boolean;
}) {
  const [busy, setBusy] = useState(false);

  async function go() {
    // The tab opens now, inside the click: opened after the await, browsers
    // treat it as a popup and block it. It gets its address once the action
    // returns. If it was blocked anyway, the dashboard opens in place.
    const tab = newTab ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;

    setBusy(true);
    const result = await action();
    if (!result.ok) {
      tab?.close();
      setBusy(false);
      showToast("error", result.error);
      return;
    }

    if (tab) {
      tab.location.href = result.data.url;
      setBusy(false);
      return;
    }
    // Stays busy: the page is leaving for Stripe.
    window.location.assign(result.data.url);
  }

  return (
    <Button
      variant={variant}
      onClick={go}
      disabled={disabled || busy}
      className="self-start"
    >
      {busy ? "Opening Stripe…" : label}
      {!busy && newTab && <ExternalLink size={14} />}
    </Button>
  );
}
