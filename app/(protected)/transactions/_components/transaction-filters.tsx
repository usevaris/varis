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
import { SelectField } from "@/app/_shared/components/inputs";
import { Button } from "@/app/_shared/components/button";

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

export function TransactionFiltersBar({
  filters,
  onChange,
}: {
  filters: TransactionFilters;
  onChange: (filters: TransactionFilters) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      {(filters.type || filters.status) && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => onChange({ type: null, status: null })}
          className="py-2! text-fg/70 hover:text-fg"
        >
          Clear filter
        </Button>
      )}
      
      <SelectField
        // label="Type"
        wrapperClassName="w-32"
        className="py-2!"
        value={filters.type ?? ""}
        // "All" is a real option, not SelectField's placeholder: the
        // placeholder renders disabled, and no filter is a choice the user
        // needs to be able to come back to.
        options={[
          { value: "", label: "All types" },
          ...TRANSACTION_TYPES.map((type) => ({
            value: type,
            label: TRANSACTION_TYPE_LABELS[type],
          })),
        ]}
        onChange={(e) =>
          onChange({ ...filters, type: parseType(e.target.value) })}
      />

      <SelectField
        // label="Status"
        wrapperClassName="w-32"
        className="py-2!"
        value={filters.status ?? ""}
        options={[
          { value: "", label: "All statuses" },
          ...TRANSACTION_STATUSES.map((status) => ({
            value: status,
            label: TRANSACTION_STATUS_LABELS[status],
          })),
        ]}
        onChange={(e) =>
          onChange({ ...filters, status: parseStatus(e.target.value) })}
      />
    </div>
  );
}
