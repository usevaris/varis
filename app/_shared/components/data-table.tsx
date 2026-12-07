"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export type DataTableAlign = "left" | "center" | "right";

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** Grid track size, e.g. "120px" or "2fr". Defaults to "1fr". */
  width?: string;
  align?: DataTableAlign;
  /** Wrap overflowing content instead of truncating it. Defaults to false (truncate). */
  wrap?: boolean;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Returning undefined for a given row leaves that row non-clickable. */
  href?: (row: T) => string | undefined;
  onRowClick?: (row: T) => void;
  /** Horizontal rule between rows. Defaults to on. */
  divider?: boolean;
  emptyState?: ReactNode;
  className?: string;
}

const ALIGN_STYLES: Record<DataTableAlign, string> = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
};

const OVERFLOW_STYLES = {
  truncate: "min-w-0 truncate",
  wrap: "min-w-0 whitespace-normal break-words",
};

function overflowClass(wrap?: boolean): string {
  return wrap ? OVERFLOW_STYLES.wrap : OVERFLOW_STYLES.truncate;
}

function gridTemplateColumns<T>(columns: DataTableColumn<T>[]): string {
  return columns.map((column) => column.width ?? "1fr").join(" ");
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  href,
  onRowClick,
  divider = false,
  emptyState,
  className,
}: DataTableProps<T>) {
  if (rows.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  const templateColumns = gridTemplateColumns(columns);

  return (
    // shrink-0: inside a page's scrolling flex column, a clipping item may
    // otherwise shrink to the page's height and clip its own rows, and the
    // page would never scroll. overflow-clip, not overflow-hidden: it clips
    // the same, but doesn't stop the header row below from sticking.
    <div
      role="table"
      className={`shrink-0 overflow-clip ${className ?? ""}`}
    >
      <div
        role="row"
        style={{ gridTemplateColumns: templateColumns }}
        // Sticks just under the page's own sticky header (sticky-header-height
        // .tsx sets the offset), on an opaque shade so rows scroll behind it.
        className="sticky top-[var(--page-header-height,0px)] z-20 grid bg-[color-mix(in_srgb,var(--fg)_5%,var(--bg))] border-b border-fg/5 gap-4 px-4 py-2.5 text-xs font-medium text-fg/60"
      >
        {columns.map((column) => (
          <span
            key={column.key}
            role="columnheader"
            className={`${ALIGN_STYLES[column.align ?? "left"]} ${overflowClass(column.wrap)}`}
          >
            {column.header}
          </span>
        ))}
      </div>

      <div className={divider ? "divide-y divide-fg/5" : undefined}>
        {rows.map((row) => (
          <DataTableRow
            key={rowKey(row)}
            row={row}
            columns={columns}
            templateColumns={templateColumns}
            href={href?.(row)}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
          />
        ))}
      </div>
    </div>
  );
}

function DataTableRow<T>({
  row,
  columns,
  templateColumns,
  href,
  onClick,
}: {
  row: T;
  columns: DataTableColumn<T>[];
  templateColumns: string;
  href?: string;
  onClick?: () => void;
}) {
  const style = { gridTemplateColumns: templateColumns };
  const className =
    `grid w-full items-center gap-4 px-4 py-3 text-left text-sm ${
      href || onClick ? "cursor-pointer transition-colors hover:bg-fg/5" : ""
    }`;

  const cells = columns.map((column) => (
    <span
      key={column.key}
      role="cell"
      className={`${ALIGN_STYLES[column.align ?? "left"]} ${overflowClass(column.wrap)}`}
    >
      {column.render(row)}
    </span>
  ));

  if (href) {
    return (
      <Link
        href={href}
        onClick={onClick}
        role="row"
        style={style}
        className={className}
      >
        {cells}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        role="row"
        style={style}
        className={className}
      >
        {cells}
      </button>
    );
  }

  return (
    <div role="row" style={style} className={className}>
      {cells}
    </div>
  );
}
