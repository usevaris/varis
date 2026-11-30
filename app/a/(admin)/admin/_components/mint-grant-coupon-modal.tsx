"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/app/_shared/components/button";
import { NumberConstraint, TextField } from "@/app/_shared/components/inputs";
import { Loader } from "@/app/_shared/components/loader";
import { CopyableText } from "@/app/_shared/components/metadata-item";
import { Modal } from "@/app/_shared/components/modal";
import type { MintedGrantCoupon } from "@/lib/admin/grant-coupons";
import { GRANT_COUPON_EXPIRY_PRESET_DAYS } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import { formatCredits } from "@/lib/money";
import { mintGrantCouponAction } from "../f/actions";

// The Mint coupon button on the Grant coupons heading, and the modal it
// opens: an amount, an expiry date with presets, and then the code, copied
// to the clipboard at once so it can go straight into a message.
//
// A coupon expires at the end of its expiry date in the admin's own time
// zone, so "30 days" means the whole of the 30th day.

const AMOUNT_CONSTRAINT = new NumberConstraint().allowDecimal();

const DEFAULT_EXPIRY_DAYS = 30;

/** Today plus `days`, as the YYYY-MM-DD a date input holds, in local time. */
function dateInDays(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** The last millisecond of a YYYY-MM-DD in local time, as ISO, or null. */
function endOfDateIso(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  return new Date(year, month - 1, day, 23, 59, 59, 999).toISOString();
}

function presetLabel(days: number): string {
  return days === 365 ? "1 year" : `${days} days`;
}

export function MintGrantCouponModal() {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("20");
  const [expiryDate, setExpiryDate] = useState(() =>
    dateInDays(DEFAULT_EXPIRY_DAYS)
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minted, setMinted] = useState<MintedGrantCoupon | null>(null);
  const [copied, setCopied] = useState(false);

  function openModal() {
    setAmount("20");
    setExpiryDate(dateInDays(DEFAULT_EXPIRY_DAYS));
    setError(null);
    setMinted(null);
    setCopied(false);
    setOpen(true);
  }

  function close() {
    if (!pending) setOpen(false);
  }

  async function mint() {
    const expiresAt = endOfDateIso(expiryDate);
    if (!expiresAt) {
      setError("Choose an expiry date.");
      return;
    }
    setPending(true);
    setError(null);
    const result = await mintGrantCouponAction({ amount, expiresAt });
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
    <>
      <Button variant="secondary" className="py-1.5!" onClick={openModal}>
        <Plus size={16} />
        Mint coupon
      </Button>

      <Modal open={open} onClose={close} size="sm">
        <div className="w-full border border-line bg-bg px-8 pt-8 pb-8 sm:px-10">
          <button
            type="button"
            onClick={close}
            disabled={pending}
            aria-label="Close"
            className="absolute top-5 right-5 z-2 p-1.5 text-fg/50 transition-colors hover:bg-fg/5 hover:text-fg cursor-pointer disabled:opacity-50"
          >
            <X size={18} />
          </button>

          <h2 className="text-xl font-medium">Mint coupon</h2>

          {minted
            ? (
              <div className="flex flex-col gap-6">
                <p className="mt-1.5 text-sm text-fg/60">
                  {formatCredits(minted.credits)}, redeemable until{" "}
                  {formatDateTime(minted.expires_at, { year: true })}.
                  {copied ? " The code is copied." : ""}
                </p>
                <div className="mt-4 text-center text-3xl font-medium tabular-nums tracking-wider">
                  <CopyableText value={minted.code} />
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setMinted(null);
                      setCopied(false);
                    }}
                  >
                    Mint another
                  </Button>
                  <Button onClick={close}>Done</Button>
                </div>
              </div>
            )
            : (
              <form
                className="flex flex-col gap-6"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!pending) void mint();
                }}
              >
                <p className="mt-1.5 text-sm text-fg/60">
                  Up to $100. The code pays once, to whoever redeems it
                  first.
                </p>

                <TextField
                  label="Amount (USD)"
                  type="number"
                  numberConstraint={AMOUNT_CONSTRAINT}
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setError(null);
                  }}
                  disabled={pending}
                  autoFocus
                />

                <div className="flex flex-col gap-2.5">
                  <TextField
                    label="Expires"
                    type="date"
                    value={expiryDate}
                    min={dateInDays(1)}
                    onChange={(event) => {
                      setExpiryDate(event.target.value);
                      setError(null);
                    }}
                    disabled={pending}
                  />
                  <div className="grid grid-cols-3 gap-2">
                    {GRANT_COUPON_EXPIRY_PRESET_DAYS.map((days) => {
                      const selected = expiryDate === dateInDays(days);
                      return (
                        <button
                          key={days}
                          type="button"
                          onClick={() => {
                            setExpiryDate(dateInDays(days));
                            setError(null);
                          }}
                          disabled={pending}
                          aria-pressed={selected}
                          className={`px-3 py-1.5 text-xs tabular-nums transition-colors cursor-pointer disabled:opacity-50 ${
                            selected
                              ? "border border-brand bg-brand/8 font-medium"
                              : "border border-fg/8 text-fg/80 hover:bg-fg/5"
                          }`}
                        >
                          {presetLabel(days)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {error && <p className="text-sm text-danger">{error}</p>}

                <Button
                  type="submit"
                  className="mt-2 py-3"
                  disabled={pending || amount === "" || expiryDate === ""}
                >
                  {pending && <Loader className="size-4" />}
                  Mint coupon
                </Button>
              </form>
            )}
        </div>
      </Modal>
    </>
  );
}
