import type { ReactNode } from "react";

// Counts per UTC day or week, with a CSS bar for the leading count. A server
// component, so it takes ready-made cells instead of DataTable's render
// functions, which can't cross from the server. Classes follow DataTable so
// the two read as one family.

export type BucketRow = {
  key: string;
  /** The bucket as SQL returned it, YYYY-MM-DD in UTC. */
  label: string;
  /** Bar width, 0 to 100. */
  barPercent: number;
  cells: ReactNode[];
};

export function BucketTable({
  labelHeader,
  barHeader,
  headers,
  rows,
}: {
  labelHeader: string;
  barHeader: string;
  headers: string[];
  rows: BucketRow[];
}) {
  const style = {
    gridTemplateColumns: `110px minmax(80px, 2fr) repeat(${headers.length}, minmax(64px, 1fr))`,
  };

  return (
    <div role="table" className="overflow-x-auto border border-fg/8">
      <div className="min-w-[640px]">
        <div
          role="row"
          style={style}
          className="grid gap-4 border-b border-fg/5 bg-fg/5 px-4 py-2.5 text-xs font-medium text-fg/60"
        >
          <span role="columnheader">{labelHeader}</span>
          <span role="columnheader">{barHeader}</span>
          {headers.map((header) => (
            <span key={header} role="columnheader" className="text-right">
              {header}
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div
            key={row.key}
            role="row"
            style={style}
            className="grid items-center gap-4 px-4 py-2 text-sm"
          >
            <span role="cell" className="tabular-nums text-fg/70">
              {row.label}
            </span>
            <span role="cell" aria-hidden className="h-2 bg-fg/5">
              <span
                className="block h-full bg-fg/40"
                style={{ width: `${row.barPercent}%` }}
              />
            </span>
            {row.cells.map((cell, i) => (
              <span
                key={headers[i]}
                role="cell"
                className="text-right tabular-nums"
              >
                {cell}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
