import { useState } from "react";
import { TOP_UP_PRESET_CENTS } from "@/lib/constants";
import {
  centsToCredits,
  centsToDollarInput,
  formatCredits,
  parseDollarsToCents,
  topUpAmountError,
} from "@/lib/money";

// The amount a top-up is for, shared by the dashboard modal and the public
// funding page: a preset, or a custom amount typed in dollars.

/** A preset amount in cents, or the custom field. */
export type AmountChoice = number | "custom";

function choiceFor(cents: number): { choice: AmountChoice; custom: string } {
  return (TOP_UP_PRESET_CENTS as readonly number[]).includes(cents)
    ? { choice: cents, custom: "" }
    : { choice: "custom", custom: centsToDollarInput(cents) };
}

/**
 * Starts on `initialCents`: its preset when there is one, otherwise the
 * custom field filled in with it.
 */
export function useTopUpAmount(initialCents: number) {
  const [state, setState] = useState(() => choiceFor(initialCents));
  const { choice, custom } = state;

  const customCents = custom.trim() ? parseDollarsToCents(custom) : null;
  const amountCents = choice === "custom" ? customCents : choice;
  const amountError = choice === "custom" && custom.trim()
    ? customCents === null
      ? "Enter an amount like 25 or 25.50."
      : topUpAmountError(customCents)
    : null;
  const amountValid = amountCents !== null && !topUpAmountError(amountCents);

  return {
    choice,
    custom,
    /** Whole cents, or null while the custom field is empty or unreadable. */
    amountCents: amountValid ? amountCents : null,
    amountError,
    /** "$50.00", or "" while there is no valid amount. */
    amountLabel: amountValid ? formatCredits(centsToCredits(amountCents)) : "",
    choose: (next: AmountChoice) => setState((s) => ({ ...s, choice: next })),
    setCustom: (value: string) => setState((s) => ({ ...s, custom: value })),
    /** Back to a starting amount, as when a modal reopens. */
    reset: (cents: number = initialCents) => setState(choiceFor(cents)),
  };
}
