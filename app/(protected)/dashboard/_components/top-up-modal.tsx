"use client";

import { useRef, useState } from "react";
import { Loader2, Trash, Trash2, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Modal } from "@/app/_shared/components/modal";
import { Button } from "@/app/_shared/components/button";
import { Skeleton } from "@/app/_shared/components/skeleton";
import { showToast } from "@/app/_shared/components/toast";
import { TOP_UP_PRESET_CENTS } from "@/lib/constants";
import {
  centsToCredits,
  formatCredits,
  parseDollarsToCents,
  topUpAmountError,
} from "@/lib/money";
import { balanceQueryKey } from "@/lib/queries/dashboard";
import type { SavedCard } from "@/lib/payments/adapter";
import {
  chargeSavedCardAction,
  listSavedCardsAction,
  removeSavedCardAction,
  startTopUpCheckoutAction,
} from "../actions";
import { cardExpiry, CardPicker } from "./card-picker";

// Adds credits to the owner's balance. Two ways to pay:
//
//   a saved card   one click, charged on the server. If the bank wants 3D
//                  Secure, the member is sent to Checkout for the same amount.
//   a new card     Stripe Checkout, where the member can tick to save it.
//
// The balance never moves here. Stripe tells the webhook the money arrived,
// and the webhook credits it.

const savedCardsQueryKey = ["top-up", "saved-cards"] as const;

const DEFAULT_PRESET_CENTS = 5_000;

/** A preset amount in cents, or the custom field. */
type AmountChoice = number | "custom";

export function TopUpModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<AmountChoice>(DEFAULT_PRESET_CENTS);
  const [custom, setCustom] = useState("");
  const [cardId, setCardId] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [pending, setPending] = useState<"pay" | "new-card" | "remove" | null>(
    null,
  );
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
      setChoice(DEFAULT_PRESET_CENTS);
      setCustom("");
      setCardId(null);
      setConfirmingRemove(false);
      setPending(null);
      setError(null);
    }
  }

  const savedCards = cards.data ?? [];
  const selectedCard = savedCards.find((card) => card.id === cardId) ??
    savedCards[0] ?? null;

  const customCents = custom.trim() ? parseDollarsToCents(custom) : null;
  const amountCents = choice === "custom" ? customCents : choice;
  const amountError = choice === "custom" && custom.trim()
    ? customCents === null
      ? "Enter an amount like 25 or 25.50."
      : topUpAmountError(customCents)
    : null;
  const amountValid = amountCents !== null && !topUpAmountError(amountCents);
  const amountLabel = amountValid
    ? formatCredits(centsToCredits(amountCents))
    : "";

  function choose(next: AmountChoice) {
    setChoice(next);
    setError(null);
  }

  async function payWithNewCard() {
    if (!amountValid) return;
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
    if (!amountValid) return;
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
    void queryClient.invalidateQueries({ queryKey: balanceQueryKey });
    onClose();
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
      <div className="spectrum-border w-full rounded-3xl bg-bg px-8 pt-8 pb-8 shadow-xl sm:px-10">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close"
          className="absolute top-5 right-5 z-2 rounded-full p-1.5 text-fg/50 transition-colors hover:bg-fg/5 hover:text-fg cursor-pointer disabled:opacity-50"
        >
          <X size={18} />
        </button>

        <h2 className="text-xl font-semibold">Top up</h2>
        <p className="mt-1.5 text-sm text-fg/60">
          Add funds your agents can spend on services.
        </p>
        <div className="flex flex-col gap-4 pb-4">
          <div className="mt-12 grid px-4 grid-cols-3 gap-2.5">
            {[...TOP_UP_PRESET_CENTS, "custom" as const].map((option) => {
              const selected = choice === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => choose(option)}
                  disabled={busy}
                  aria-pressed={selected}
                  className={`rounded-full px-3 py-2.5 text-sm tabular-nums transition-colors cursor-pointer disabled:opacity-50 ${
                    selected
                      ? "spectrum-border bg-fg/10 font-medium [--spectrum-width:1.5px]"
                      : "border border-fg/8 text-fg/80 hover:bg-fg/5"
                  }`}
                >
                  {option === "custom"
                    ? "Custom"
                    : `$${(option / 100).toLocaleString("en-US")}`}
                </button>
              );
            })}
          </div>

          {choice === "custom" && (
            <label className="mt-8 flex flex-col items-center gap-2">
              <span
                className={`flex items-baseline justify-center text-5xl font-semibold tracking-tight tabular-nums ${
                  custom ? "text-fg" : "text-fg/25"
                }`}
              >
                <span className="text-fg/25">
                  $
                </span>
                <input
                  value={custom}
                  onChange={(e) => {
                    setCustom(e.target.value);
                    setError(null);
                  }}
                  placeholder="0.00"
                  inputMode="decimal"
                  autoComplete="off"
                  autoFocus
                  disabled={busy}
                  aria-invalid={!!amountError}
                  style={{ width: `${Math.max(custom.length, 4)}ch` }}
                  className="bg-transparent text-center text-fg outline-none placeholder:text-fg/25"
                />
              </span>
              <span className="text-sm mt-2 text-fg/50">
                Amount ($10 - 2k)
              </span>
              {amountError && (
                <span className="text-sm text-red-600">{amountError}</span>
              )}
            </label>
          )}

          <div className="mt-8 px-4">
            {cards.isPending
              ? <Skeleton className="h-6 w-full rounded-lg" />
              : selectedCard && (
                <div className="flex items-start justify-between gap-6">
                  <span className="text-sm text-fg/60">Card</span>
                  <div className="flex items-center gap-4">
                    {!confirmingRemove && (
                      <button
                        type="button"
                        title="Remove this card"
                        className="text-fg/50 hover:text-red-500 cursor-pointer disabled:opacity-50"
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

          {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

          {confirmingRemove && selectedCard
            ? (
              <div className="mt-2 rounded-2xl border border-red-500/25 bg-red-500/5 p-5">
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
                      <Loader2 className="h-4 w-4 animate-spin" />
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
                        variant="accent"
                        className="py-3"
                        onClick={() => payWithSavedCard(selectedCard)}
                        disabled={!amountValid || busy}
                      >
                        {pending === "pay" && (
                          <Loader2 className="h-4 w-4 animate-spin" />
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
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        Pay with a new card
                      </button>
                    </>
                  )
                  : (
                    <Button
                      variant="accent"
                      className="py-3"
                      onClick={payWithNewCard}
                      disabled={!amountValid || busy || cards.isPending}
                    >
                      {pending === "new-card" && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      Pay {amountLabel}
                    </Button>
                  )}
              </div>
            )}
        </div>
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
