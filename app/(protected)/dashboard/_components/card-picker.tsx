"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import type { SavedCard } from "@/lib/payments/adapter";
import { CardBrandMark } from "./card-brand-mark";

// The saved-card choice in the top-up modal. A native <select> can't draw a
// logo in its options, so this is a small listbox: a flat trigger showing the
// chosen card, and a popover of the others.
//
// The popover is portalled to <body> and fixed to the trigger, so it floats
// over the modal and the page instead of pushing them down, and a long list
// scrolls within it. It opens upward when there is more room above.

/** Gap between the trigger and the list, and from the viewport's edge. */
const GAP_PX = 8;
const MAX_LIST_HEIGHT_PX = 320;

type ListPosition = {
  right: number;
  maxHeight: number;
} & ({ top: number } | { bottom: number });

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
  const [position, setPosition] = useState<ListPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Pin the list to the trigger, and keep it there while anything scrolls or
  // the window resizes.
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const right = window.innerWidth - rect.right;
      const below = window.innerHeight - rect.bottom - GAP_PX * 2;
      const above = rect.top - GAP_PX * 2;
      setPosition(
        below >= Math.min(MAX_LIST_HEIGHT_PX, above)
          ? {
            top: rect.bottom + GAP_PX,
            right,
            maxHeight: Math.min(MAX_LIST_HEIGHT_PX, below),
          }
          : {
            bottom: window.innerHeight - rect.top + GAP_PX,
            right,
            maxHeight: Math.min(MAX_LIST_HEIGHT_PX, above),
          },
      );
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  // Close on a click anywhere outside the trigger and the list.
  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !listRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  // Once the list is on screen, focus the chosen card so the arrow keys
  // start there. The list mounts a render after opening, once it's placed.
  const listShown = open && position !== null;
  useEffect(() => {
    if (!listShown) return;
    const index = cards.findIndex((card) => card.id === selected.id);
    optionRefs.current[Math.max(index, 0)]?.focus();
  }, [listShown, cards, selected.id]);

  function choose(cardId: string) {
    onSelect(cardId);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open) return;
    if (e.key === "Escape") {
      // Close the list, not the modal behind it.
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
      triggerRef.current?.focus();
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
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-2 text-sm transition-colors hover:text-fg cursor-pointer disabled:opacity-50"
      >
        <CardSummary card={selected} />
        <ChevronDown
          size={16}
          className={`text-fg/50 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && position && createPortal(
        <div
          ref={listRef}
          role="listbox"
          aria-label="Saved cards"
          onKeyDown={handleKeyDown}
          style={position}
          className="border border-fg/12 fixed z-60 min-w-64 overflow-y-auto rounded-2xl bg-bg p-1 space-y-1 shadow-xl"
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
                className="flex w-full items-center justify-between gap-4 rounded-xl px-3 py-2 text-sm outline-none transition-colors hover:bg-fg/5 focus:bg-fg/5 cursor-pointer"
              >
                <CardSummary card={card} />
                {isSelected && <Check size={16} className="text-blue-500" />}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </>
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
