"use client";

import { TOP_UP_PRESET_CENTS } from "@/lib/constants";
import type { AmountChoice } from "@/lib/payments/top-up-amount";

/**
 * Preset amounts in three columns with a Custom option, and the custom field
 * it reveals. State lives in useTopUpAmount; this only draws it.
 */
export function TopUpAmountPicker({
  choice,
  custom,
  amountError,
  onChoose,
  onCustomChange,
  disabled,
}: {
  choice: AmountChoice;
  custom: string;
  amountError: string | null;
  onChoose: (choice: AmountChoice) => void;
  onCustomChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <>
      <div className="mt-12 grid px-4 grid-cols-3 gap-2.5">
        {[...TOP_UP_PRESET_CENTS, "custom" as const].map((option) => {
          const selected = choice === option;
          return (
            <button
              key={option}
              type="button"
              onClick={() => onChoose(option)}
              disabled={disabled}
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
            <span className="text-fg/25">$</span>
            <input
              value={custom}
              onChange={(e) => onCustomChange(e.target.value)}
              placeholder="0.00"
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              disabled={disabled}
              aria-invalid={!!amountError}
              style={{ width: `${Math.max(custom.length, 4)}ch` }}
              className="bg-transparent text-center text-fg outline-none placeholder:text-fg/25"
            />
          </span>
          <span className="text-sm mt-2 text-fg/50">Amount ($10 - 2k)</span>
          {amountError && (
            <span className="text-sm text-red-600">{amountError}</span>
          )}
        </label>
      )}
    </>
  );
}
