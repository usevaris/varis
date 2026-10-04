"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { SavedCard } from "@/lib/payments/adapter";
import { CardBrandMark } from "./card-brand-mark";

// The saved-card choice in the top-up modal. A native <select> can't draw a
// logo in its options, so this is a small listbox: a flat trigger showing the
// chosen card, and a popover of the others.

export function CardPicker({
  cards,
  selected,
  onSelect,
  disabled,
}: {
  cards: SavedCard[];
  selected: SavedCard;
  onSelect: (cardId: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Close on a click anywhere else.
  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  // Opening moves focus to the chosen card, so the arrow keys start there.
  useEffect(() => {
    if (!open) return;
    const index = cards.findIndex((card) => card.id === selected.id);
    optionRefs.current[Math.max(index, 0)]?.focus();
  }, [open, cards, selected.id]);

  function choose(cardId: string) {
    onSelect(cardId);
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open) return;
    if (e.key === "Escape") {
      // Close the list, not the modal behind it.
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const current = optionRefs.current.findIndex(
        (el) => el === document.activeElement,
      );
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = (current + step + cards.length) % cards.length;
      optionRefs.current[next]?.focus();
    }
  }

  return (
    <div ref={rootRef} className="relative" onKeyDown={handleKeyDown}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-2 text-sm transition-colors hover:text-fg cursor-pointer disabled:opacity-50"
      >
        <CardSummary card={selected} />
        <ChevronDown
          size={16}
          className={`text-fg/50 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Saved cards"
          className="spectrum-border absolute right-0 top-full z-10 mt-2 min-w-64 rounded-2xl bg-bg p-1.5 shadow-xl"
        >
          {cards.map((card, index) => {
            const isSelected = card.id === selected.id;
            return (
              <button
                key={card.id}
                ref={(el) => {
                  optionRefs.current[index] = el;
                }}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => choose(card.id)}
                className="flex w-full items-center justify-between gap-4 rounded-xl px-3 py-2.5 text-sm outline-none transition-colors hover:bg-fg/5 focus:bg-fg/5 cursor-pointer"
              >
                <CardSummary card={card} />
                {isSelected && <Check size={16} className="text-blue-500" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Logo, last four, and expiry: "VISA •••• 4242 (10/27)". */
export function CardSummary({ card }: { card: SavedCard }) {
  return (
    <span className="flex items-center gap-2 tabular-nums">
      <CardBrandMark brand={card.brand} brandName={card.brandName} />
      <span>•••• {card.last4}</span>
      <span className="text-fg/50">({cardExpiry(card)})</span>
    </span>
  );
}

export function cardExpiry(card: SavedCard): string {
  return `${String(card.expMonth).padStart(2, "0")}/${
    String(card.expYear).slice(-2)
  }`;
}
