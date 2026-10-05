"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { showToast } from "@/app/_shared/components/toast";
import { refreshBalanceUntilCredited } from "@/lib/queries/dashboard";

// Stripe Checkout sends the member back to /dashboard?topup=success or
// ?topup=cancelled. Say what happened once, then drop the parameter so a
// reload doesn't say it again.
//
// Success means Stripe took the payment. The balance moves when the webhook
// credits it, usually within seconds, so it is rechecked until it does.
//
// useSearchParams needs a Suspense boundary on a prerendered page; the page
// wraps this in one.

export function TopUpReturnNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const outcome = params.get("topup");
  const queryClient = useQueryClient();

  useEffect(() => {
    if (outcome === "success") {
      showToast("success", "Payment received. Your balance updates in a moment.");
      void refreshBalanceUntilCredited(queryClient);
    } else if (outcome === "cancelled") {
      showToast("neutral", "Top-up cancelled. You were not charged.");
    } else {
      return;
    }
    router.replace(pathname, { scroll: false });
  }, [outcome, pathname, router, queryClient]);

  return null;
}
