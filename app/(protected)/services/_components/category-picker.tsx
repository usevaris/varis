"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { ServiceCategory } from "@/lib/queries/agent";

export interface CategoryPickerProps {
  allCategories: ServiceCategory[];
  selected: Set<string>;
  /** Toggles one slug in or out — the same handler works for picking a
   * search result and for the pill's remove button. */
  onToggle: (slug: string) => void;
}

/**
 * Type-to-search category picker: selected categories render as removable
 * pills, and the input filters the (potentially long-running) category list
 * down to matches instead of showing them all as a fixed checkbox list.
 */
export function CategoryPicker({
  allCategories,
  selected,
  onToggle,
}: CategoryPickerProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const selectedCategories = allCategories.filter((c) => selected.has(c.slug));

  const matches = query.trim() === ""
    ? []
    : allCategories.filter((c) =>
      !selected.has(c.slug) &&
      (c.label.toLowerCase().includes(query.toLowerCase()) ||
        c.slug.toLowerCase().includes(query.toLowerCase()))
    ).slice(0, 8);

  function selectMatch(slug: string) {
    onToggle(slug);
    setQuery("");
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && matches.length > 0) {
      e.preventDefault();
      selectMatch(matches[0].slug);
    } else if (e.key === "Backspace" && query === "" && selectedCategories.length > 0) {
      onToggle(selectedCategories[selectedCategories.length - 1].slug);
    }
  }

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-fg/8 p-2">
        {selectedCategories.map((category) => (
          <span
            key={category.slug}
            className="flex items-center gap-1 rounded-full bg-fg/10 py-1 pl-2.5 pr-1.5 text-xs font-medium text-fg/80"
          >
            {category.label}
            <button
              type="button"
              onClick={() => onToggle(category.slug)}
              aria-label={`Remove ${category.label}`}
              className="rounded-full p-0.5 hover:bg-fg/15"
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={handleKeyDown}
          placeholder={selectedCategories.length === 0
            ? "Type to search categories…"
            : "Add another…"}
          className="min-w-[10ch] flex-1 bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-fg/40"
        />
      </div>

      {open && matches.length > 0 && (
        <div className="absolute z-10 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-fg/8 bg-bg shadow-lg">
          {matches.map((category) => (
            <button
              key={category.slug}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => selectMatch(category.slug)}
              className="block w-full px-3 py-2 text-left text-sm hover:bg-fg/5"
            >
              {category.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
