"use client";

import { useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Modal } from "@/app/_shared/components/modal";
import { Button } from "@/app/_shared/components/button";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { TextField } from "@/app/_shared/components/inputs";
import { showToast } from "@/app/_shared/components/toast";
import { TopUpAmountPicker } from "@/app/_shared/components/top-up-amount-picker";
import { useTopUpAmount } from "@/lib/payments/top-up-amount";
import { refreshBalanceUntilCredited } from "@/lib/queries/dashboard";
import { formatCredits } from "@/lib/money";
import type { SavedCard } from "@/lib/payments/adapter";
import {
  chargeSavedCardAction,
  listSavedCardsAction,
  redeemGrantCouponAction,
  removeSavedCardAction,
  startTopUpCheckoutAction,
} from "../actions";
import { cardExpiry, CardPicker } from "./card-picker";
import { Loader } from "@/app/_shared/components/loader";

// Adds credits to the owner's balance. Two ways to pay:
//
//   a saved card   one click, charged on the server. If the bank wants 3D
//                  Secure, the member is sent to Checkout for the same amount.
//   a new card     Stripe Checkout, where the member can tick to save it.
//
// The balance never moves here for a card. Stripe tells the webhook the money
// arrived, and the webhook credits it.
//
// Or no payment at all: "I have a coupon" switches the modal to an 8-character
// grant coupon code, which the server redeems at once.

const savedCardsQueryKey = ["top-up", "saved-cards"] as const;

const DEFAULT_PRESET_CENTS = 5_000;

export function TopUpModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const amount = useTopUpAmount(DEFAULT_PRESET_CENTS);
  const { amountCents, amountLabel } = amount;
  const [cardId, setCardId] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [pending, setPending] = useState<
    "pay" | "new-card" | "remove" | "coupon" | null
  >(null);
  const [mode, setMode] = useState<"card" | "coupon">("card");
  const [couponCode, setCouponCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  // One key per payment attempt: a second click while the first is in flight
  // reuses it, so Stripe charges once. Cleared once the attempt has an answer.
  const attemptKey = useRef<string | null>(null);

  const cards = useQuery({
    queryKey: savedCardsQueryKey,
    queryFn: async () => {
      const result = await listSavedCardsAction();
      if (!result.ok) throw new Error(result.error);
      return result.data;
    },
    enabled: open,
    staleTime: 0,
  });

  // Reset on every open, during render rather than in an effect.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      amount.reset();
      setMode("card");
      setCouponCode("");
      setCardId(null);
      setConfirmingRemove(false);
      setPending(null);
      setError(null);
    }
  }

  const savedCards = cards.data ?? [];
  const selectedCard = savedCards.find((card) => card.id === cardId) ??
    savedCards[0] ?? null;

  const amountValid = amountCents !== null;

  async function payWithNewCard() {
    if (amountCents === null) return;
    setPending("new-card");
    setError(null);
    const result = await startTopUpCheckoutAction(amountCents);
    if (!result.ok) {
      setError(result.error);
      setPending(null);
      return;
    }
    // Stays pending: the page is leaving for Stripe.
    window.location.assign(result.data.url);
  }

  async function payWithSavedCard(card: SavedCard) {
    if (amountCents === null) return;
    attemptKey.current ??= crypto.randomUUID();
    setPending("pay");
    setError(null);

    const result = await chargeSavedCardAction({
      cardId: card.id,
      amountCents,
      idempotencyKey: attemptKey.current,
    });

    if (result.ok && result.data.status === "checkout") {
      window.location.assign(result.data.url);
      return;
    }

    attemptKey.current = null;
    setPending(null);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data.status === "declined") {
      setError(result.data.message);
      return;
    }

    showToast(
      "success",
      `Payment of ${amountLabel} received. Your balance updates in a moment.`,
    );
    void refreshBalanceUntilCredited(queryClient);
    onClose();
  }

  async function applyCoupon() {
    setPending("coupon");
    setError(null);
    const result = await redeemGrantCouponAction(couponCode);
    setPending(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    showToast(
      "success",
      `Coupon applied. ${formatCredits(result.data.credits)} added to your balance.`,
    );
    void queryClient.invalidateQueries({ queryKey: ["balances"] });
    void queryClient.invalidateQueries({ queryKey: ["transactions"] });
    onClose();
  }

  function switchMode(next: "card" | "coupon") {
    setMode(next);
    setConfirmingRemove(false);
    setError(null);
  }

  async function removeCard(card: SavedCard) {
    setPending("remove");
    setError(null);
    const result = await removeSavedCardAction(card.id);
    setPending(null);
    setConfirmingRemove(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCardId(null);
    queryClient.setQueryData(
      savedCardsQueryKey,
      (prev: SavedCard[] | undefined) => prev?.filter((c) => c.id !== card.id),
    );
    showToast("success", `${cardLabel(card)} removed`);
  }

  const busy = pending !== null;

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} size="sm">
      <div className="w-full border border-line bg-bg px-8 pt-8 pb-8 sm:px-10">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close"
          className="absolute top-5 right-5 z-2 p-1.5 text-fg/50 transition-colors hover:bg-fg/5 hover:text-fg cursor-pointer disabled:opacity-50"
        >
          <X size={18} />
        </button>

        <h2 className="text-xl font-medium">Top up</h2>
        <p className="mt-1.5 text-sm text-fg/60">
          {mode === "coupon"
            ? "Enter the 8-character code from your coupon."
            : "Add funds your agents can spend on services."}
        </p>
        {mode === "coupon"
          ? (
            <form
              className="flex flex-col gap-4 pb-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (couponCode.length === 8 && !busy) void applyCoupon();
              }}
            >
              <TextField
                label="Coupon code"
                value={couponCode}
                // Letters and digits only, uppercased, so a pasted
                // "7kq2-mz9d" still fits. Cut after stripping, not with
                // maxLength, which would cut first. The server reads O, I,
                // and L as Crockford does.
                onChange={(event) => {
                  setCouponCode(
                    event.target.value
                      .replace(/[^0-9a-z]/gi, "")
                      .toUpperCase()
                      .slice(0, 8),
                  );
                  setError(null);
                }}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus
                placeholder="7KQ2MZ9D"
                disabled={busy}
                wrapperClassName="mt-8 px-4"
                className="tabular-nums tracking-wider"
              />

              {error && <p className="px-4 text-sm text-danger">{error}</p>}

              <div className="mt-8 px-4 flex flex-col items-stretch gap-6">
                <Button
                  type="submit"
                  className="py-3"
                  disabled={couponCode.length !== 8 || busy}
                >
                  {pending === "coupon" && <Loader className="size-4" />}
                  Apply coupon
                </Button>
                <button
                  type="button"
                  onClick={() => switchMode("card")}
                  disabled={busy}
                  className="text-sm text-fg/60 hover:text-fg cursor-pointer disabled:opacity-50"
                >
                  Pay with a card instead
                </button>
              </div>
            </form>
          )
          : (
            <div className="flex flex-col gap-4 pb-4">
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
                disabled={busy}
              />

              <div className="mt-8 px-4">
                {cards.isPending
                  ? <Skeleton className="h-6 w-full" />
                  : selectedCard && (
                    <div className="flex items-start justify-between gap-6">
                      <span className="text-sm text-fg/60">Card</span>
                      <div className="flex items-center gap-4">
                        {!confirmingRemove && (
                          <button
                            type="button"
                            title="Remove this card"
                            className="text-fg/50 hover:text-danger cursor-pointer disabled:opacity-50"
                            onClick={() => setConfirmingRemove(true)}
                            disabled={busy}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                        <CardPicker
                          cards={savedCards}
                          selected={selectedCard}
                          onSelect={(id) => {
                            setCardId(id);
                            setConfirmingRemove(false);
                          }}
                          disabled={busy || confirmingRemove}
                        />
                      </div>
                    </div>
                  )}
                {cards.isError && (
                  <p className="text-xs text-fg/60">
                    Your saved cards could not be loaded. You can still pay with a
                    card.
                  </p>
                )}
              </div>

              {error && <p className="mt-6 text-sm text-danger">{error}</p>}

              {confirmingRemove && selectedCard
                ? (
                  <div className="mt-2 border border-danger/25 bg-danger/5 p-5">
                    <p className="text-sm font-medium">
                      Remove {cardLabel(selectedCard)}?
                    </p>
                    <p className="mt-2 text-sm text-fg/60">
                      You can save it again the next time you pay with a new card.
                    </p>
                    <div className="mt-5 flex justify-end gap-2">
                      <Button
                        variant="secondary"
                        className="py-1.5!"
                        onClick={() => setConfirmingRemove(false)}
                        disabled={busy}
                      >
                        Keep card
                      </Button>
                      <Button
                        variant="danger"
                        className="py-1.5!"
                        onClick={() => removeCard(selectedCard)}
                        disabled={busy}
                      >
                        {pending === "remove" && (
                          <Loader className="size-4" />
                        )}
                        Remove
                      </Button>
                    </div>
                  </div>
                )
                : (
                  <div className="mt-8 px-4 flex flex-col items-stretch gap-6">
                    {selectedCard
                      ? (
                        <>
                          <Button
                            className="py-3"
                            onClick={() => payWithSavedCard(selectedCard)}
                            disabled={!amountValid || busy}
                          >
                            {pending === "pay" && (
                              <Loader className="size-4" />
                            )}
                            Pay {amountLabel} with {cardShortLabel(selectedCard)}
                          </Button>
                          <button
                            type="button"
                            onClick={payWithNewCard}
                            disabled={!amountValid || busy}
                            className="inline-flex items-center justify-center gap-2 text-sm text-fg/60 hover:text-fg cursor-pointer disabled:opacity-50"
                          >
                            {pending === "new-card" && (
                              <Loader className="size-3.5" />
                            )}
                            Pay with a new card
                          </button>
                        </>
                      )
                      : (
                        <Button
                          className="py-3"
                          onClick={payWithNewCard}
                          disabled={!amountValid || busy || cards.isPending}
                        >
                          {pending === "new-card" && (
                            <Loader className="size-4" />
                          )}
                          Pay {amountLabel}
                        </Button>
                      )}
                    <button
                      type="button"
                      onClick={() => switchMode("coupon")}
                      disabled={busy}
                      className="text-sm text-fg/60 hover:text-fg cursor-pointer disabled:opacity-50"
                    >
                      I have a coupon
                    </button>
                  </div>
                )}
            </div>
          )}
      </div>
    </Modal>
  );
}

/** For text: "Visa •••• 4242 (10/27)". */
function cardLabel(card: SavedCard): string {
  return `${cardShortLabel(card)} (${cardExpiry(card)})`;
}

/** For the pay button, where the expiry is noise: "Visa •••• 4242". */
function cardShortLabel(card: SavedCard): string {
  return `${card.brandName} •••• ${card.last4}`;
}
