"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/app/_shared/components/button";
import { TopUpAmountPicker } from "@/app/_shared/components/top-up-amount-picker";
import { useTopUpAmount } from "@/lib/payments/top-up-amount";
import { startFundingCheckoutAction } from "../actions";

/** Amount, then Stripe Checkout. No saved cards: this page has no account. */
export function FundForm({
  token,
  suggestedCents,
}: {
  token: string;
  suggestedCents: number;
}) {
  const amount = useTopUpAmount(suggestedCents);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    if (amount.amountCents === null) return;
    setPending(true);
    setError(null);
    const result = await startFundingCheckoutAction(token, amount.amountCents);
    if (!result.ok) {
      setError(result.error);
      setPending(false);
      return;
    }
    // Stays pending: the page is leaving for Stripe.
    window.location.assign(result.url);
  }

  return (
    <>
      <TopUpAmountPicker
        choice={amount.choice}
        custom={amount.custom}
        amountError={amount.amountError}
        onChoose={(next) => {
          amount.choose(next);
          setError(null);
        }}
        onCustomChange={(value) => {
          amount.setCustom(value);
          setError(null);
        }}
        disabled={pending}
      />

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <Button
        variant="accent"
        className="mt-10 w-full py-3"
        onClick={pay}
        disabled={amount.amountCents === null || pending}
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        Pay {amount.amountLabel}
      </Button>
    </>
  );
}
