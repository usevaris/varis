"use client";

import {
  TRANSACTION_STATUSES,
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_TYPES,
  type TransactionFilters,
  type TransactionStatus,
  type TransactionType,
} from "@/lib/queries/transactions";
import { TRANSACTION_STATUS_LABELS } from "@/app/_shared/components/transaction-status";

// Filters are URL state, not component state: a filtered view has to survive a
// refresh and be shareable — "here is the call that charged you" is a link
// someone sends to support, not a sequence of clicks they describe.

export const TYPE_PARAM = "type";
export const STATUS_PARAM = "status";

export function parseType(value: string | null): TransactionType | null {
  return TRANSACTION_TYPES.includes(value as TransactionType)
    ? (value as TransactionType)
    : null;
}

export function parseStatus(value: string | null): TransactionStatus | null {
  return TRANSACTION_STATUSES.includes(value as TransactionStatus)
    ? (value as TransactionStatus)
    : null;
}

function Select<T extends string>({
  label,
  value,
  options,
  allLabel,
  onChange,
}: {
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  allLabel: string;
  onChange: (value: T | null) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-fg/60">
      {label}
      <select
        value={value ?? ""}
        onChange={(e) => onChange((e.target.value || null) as T | null)}
        className="cursor-pointer rounded-full border border-fg/8 bg-bg px-3 py-1.5 text-xs text-fg outline-none hover:bg-fg/5 focus:border-fg/20"
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TransactionFiltersBar({
  filters,
  onChange,
}: {
  filters: TransactionFilters;
  onChange: (filters: TransactionFilters) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Select
        label="Type"
        value={filters.type}
        allLabel="All types"
        options={TRANSACTION_TYPES.map((type) => ({
          value: type,
          label: TRANSACTION_TYPE_LABELS[type],
        }))}
        onChange={(type) => onChange({ ...filters, type })}
      />
      <Select
        label="Status"
        value={filters.status}
        allLabel="All statuses"
        options={TRANSACTION_STATUSES.map((status) => ({
          value: status,
          label: TRANSACTION_STATUS_LABELS[status],
        }))}
        onChange={(status) => onChange({ ...filters, status })}
      />
      {(filters.type || filters.status) && (
        <button
          type="button"
          onClick={() => onChange({ type: null, status: null })}
          className="cursor-pointer text-xs text-fg/60 underline underline-offset-2 hover:text-fg"
        >
          Clear
        </button>
      )}
    </div>
  );
}
