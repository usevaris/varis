"use client";

import { useRef, useState } from "react";
import { ChevronDown, Loader2, X } from "lucide-react";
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

export function TopUpModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [presetCents, setPresetCents] = useState<number | null>(
    DEFAULT_PRESET_CENTS,
  );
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
      setPresetCents(DEFAULT_PRESET_CENTS);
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
  const amountCents = presetCents ?? customCents;
  const amountError = custom.trim()
    ? customCents === null
      ? "Enter an amount like 25 or 25.50."
      : topUpAmountError(customCents)
    : null;
  const amountValid = amountCents !== null && !topUpAmountError(amountCents);
  const amountLabel = amountValid ? formatCredits(centsToCredits(amountCents)) : "";

  function choosePreset(cents: number) {
    setPresetCents(cents);
    setCustom("");
    setError(null);
  }

  function typeCustom(value: string) {
    setCustom(value);
    setPresetCents(null);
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
    <Modal open={open} onClose={busy ? () => {} : onClose} size="md">
      <div className="relative w-full rounded-3xl border border-fg/8 bg-bg px-8 pt-8 pb-7 shadow-xl sm:px-10">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close"
          className="absolute top-5 right-5 rounded-full p-1.5 text-fg/50 transition-colors hover:bg-fg/5 hover:text-fg cursor-pointer disabled:opacity-50"
        >
          <X size={18} />
        </button>

        <h2 className="text-xl font-semibold">Top up</h2>
        <p className="mt-1.5 text-sm text-fg/60">
          Add funds your agents can spend on services.
        </p>

        <div className="mt-8 grid grid-cols-5 gap-2.5">
          {TOP_UP_PRESET_CENTS.map((cents) => {
            const selected = presetCents === cents;
            return (
              <button
                key={cents}
                type="button"
                onClick={() => choosePreset(cents)}
                disabled={busy}
                aria-pressed={selected}
                className={`rounded-full px-2 py-2.5 text-sm tabular-nums transition-colors cursor-pointer disabled:opacity-50 ${
                  selected
                    ? "arc-border bg-fg/5 font-medium"
                    : "border border-fg/8 text-fg/80 hover:bg-fg/5"
                }`}
              >
                ${(cents / 100).toLocaleString("en-US")}
              </button>
            );
          })}
        </div>

        <label className="mt-8 flex flex-col items-center gap-1.5">
          <span
            className={`flex items-baseline justify-center text-3xl font-semibold tabular-nums ${
              custom ? "text-fg" : "text-fg/25"
            }`}
          >
            $
            <input
              value={custom}
              onChange={(e) => typeCustom(e.target.value)}
              placeholder="0.00"
              inputMode="decimal"
              autoComplete="off"
              disabled={busy}
              aria-invalid={!!amountError}
              style={{ width: `${Math.max(custom.length, 4)}ch` }}
              className="bg-transparent text-center text-fg outline-none placeholder:text-fg/25 caret-blue-500"
            />
          </span>
          <span className="text-xs text-fg/50">
            Custom amount, $10 to $2,000
          </span>
          {amountError && (
            <span className="text-xs text-red-600">{amountError}</span>
          )}
        </label>

        <div className="mt-8">
          {cards.isPending
            ? <Skeleton className="h-12 w-full rounded-xl" />
            : selectedCard && (
              <div className="flex flex-col gap-2">
                <span className="text-xs text-fg/50">Card</span>
                <div className="relative">
                  <select
                    value={selectedCard.id}
                    onChange={(e) => {
                      setCardId(e.target.value);
                      setConfirmingRemove(false);
                    }}
                    disabled={busy}
                    aria-label="Card"
                    className="w-full appearance-none rounded-xl bg-fg/5 px-4 py-3 pr-10 text-sm outline-none transition-colors hover:bg-fg/[0.07] focus:bg-fg/[0.07] cursor-pointer disabled:opacity-50"
                  >
                    {savedCards.map((card) => (
                      <option key={card.id} value={card.id}>
                        {cardLabel(card)} · expires{" "}
                        {String(card.expMonth).padStart(2, "0")}/
                        {String(card.expYear).slice(-2)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-fg/50"
                  />
                </div>
                {confirmingRemove
                  ? (
                    <p className="text-xs text-fg/70">
                      Remove {cardLabel(selectedCard)}?{" "}
                      <button
                        type="button"
                        className="font-medium text-red-600 cursor-pointer"
                        onClick={() => removeCard(selectedCard)}
                        disabled={busy}
                      >
                        {pending === "remove" ? "Removing…" : "Remove"}
                      </button>{" "}
                      <button
                        type="button"
                        className="font-medium cursor-pointer"
                        onClick={() => setConfirmingRemove(false)}
                        disabled={busy}
                      >
                        Keep
                      </button>
                    </p>
                  )
                  : (
                    <button
                      type="button"
                      className="self-start text-xs text-fg/50 hover:text-fg cursor-pointer"
                      onClick={() => setConfirmingRemove(true)}
                      disabled={busy}
                    >
                      Remove this card
                    </button>
                  )}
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

        <div className="mt-8 flex flex-col items-stretch gap-4">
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
                  Pay {amountLabel} with {cardLabel(selectedCard)}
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
      </div>
    </Modal>
  );
}

function cardLabel(card: SavedCard): string {
  return `${card.brand} •••• ${card.last4}`;
}
