"use client";

import { useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Badge, type BadgeTone } from "@/app/_shared/components/badge";
import type { PayoutsStatus } from "@/lib/payments/payouts";
import { payoutsStatusAction } from "../actions";

// The owner's payouts status, shared by the dashboard's earnings card and the
// earnings panel, and how either one opens the panel.

/** ?panel=earnings opens the earnings panel over the dashboard. */
export const EARNINGS_PANEL_PARAM = "panel";
export const EARNINGS_PANEL_VALUE = "earnings";

export const payoutsStatusQueryKey = ["payouts", "status"] as const;

/**
 * The status as stored, kept current by the webhook. No call to Stripe, so
 * it is cheap enough for every dashboard load. The open panel refreshes it
 * from Stripe.
 */
export function usePayoutsStatus() {
  return useQuery({
    queryKey: payoutsStatusQueryKey,
    queryFn: async () => {
      const result = await payoutsStatusAction();
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
  });
}

const STATUS_BADGES: Record<PayoutsStatus, { tone: BadgeTone; label: string }> =
  {
    not_started: { tone: "neutral", label: "Not started" },
    pending: { tone: "warning", label: "Under review" },
    verified: { tone: "positive", label: "Verified" },
    restricted: { tone: "critical", label: "Restricted" },
  };

export function PayoutsStatusBadge({ status }: { status: PayoutsStatus }) {
  const { tone, label } = STATUS_BADGES[status];
  return <Badge tone={tone}>{label}</Badge>;
}

/**
 * Opens the earnings panel by setting ?panel=earnings with router.replace,
 * the way the transactions page opens its panel, keeping other parameters.
 *
 * The parameters are read at click time rather than with useSearchParams,
 * which would need a Suspense boundary around every card that uses this.
 */
export function useOpenEarningsPanel() {
  const router = useRouter();
  const pathname = usePathname();

  return useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    params.set(EARNINGS_PANEL_PARAM, EARNINGS_PANEL_VALUE);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [pathname, router]);
}
