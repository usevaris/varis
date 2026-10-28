"use client";

import { useState } from "react";
import { Button } from "@/app/_shared/components/button";
import { NumberConstraint, TextField } from "@/app/_shared/components/inputs";
import { Loader } from "@/app/_shared/components/loader";
import { CopyableText } from "@/app/_shared/components/metadata-item";
import type { MintedGrantCoupon } from "@/lib/admin/grant-coupons";
import { formatCredits } from "@/lib/money";
import { mintGrantCouponAction } from "../f/actions";

// Mints one coupon for a dollar amount and shows its code, copied to the
// clipboard at once so it can go straight into a message.

const AMOUNT_CONSTRAINT = new NumberConstraint().allowDecimal();

export function MintGrantCouponForm() {
  const [amount, setAmount] = useState("20");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minted, setMinted] = useState<MintedGrantCoupon | null>(null);
  const [copied, setCopied] = useState(false);

  async function mint() {
    setPending(true);
    setError(null);
    setMinted(null);
    setCopied(false);
    const result = await mintGrantCouponAction(amount);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMinted(result.coupon);
    try {
      await navigator.clipboard.writeText(result.coupon.code);
      setCopied(true);
    } catch {
      // The code is on screen to copy by hand.
    }
  }

  return (
    <div className="flex flex-col gap-4 border border-fg/8 p-4 sm:flex-row sm:items-end sm:justify-between">
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void mint();
        }}
      >
        <TextField
          label="Amount (USD)"
          type="number"
          numberConstraint={AMOUNT_CONSTRAINT}
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
            setError(null);
          }}
          error={error ?? undefined}
          disabled={pending}
          wrapperClassName="w-40"
        />
        <Button type="submit" disabled={pending || amount === ""}>
          {pending && <Loader className="size-4" />}
          Mint coupon
        </Button>
      </form>

      {minted && (
        <div className="flex flex-col gap-1 sm:items-end">
          <p className="text-xs text-fg/60">
            {formatCredits(minted.credits)} coupon
            {copied ? ", copied" : ""}
          </p>
          <div className="text-2xl font-medium tabular-nums tracking-wider">
            <CopyableText value={minted.code} />
          </div>
        </div>
      )}
    </div>
  );
}
