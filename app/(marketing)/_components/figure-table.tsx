import type { ReactNode } from "react";

export type FigureColumn = {
  label: string;
  /** Right-aligned with tabular figures, for numbers. */
  numeric?: boolean;
};

/**
 * A table of figures in running text, such as a paper's results. Ruled
 * rows, a quiet header, numbers right-aligned so their digits line up.
 * Scrolls sideways on its own when it is wider than a phone, so the page
 * never does. A `total` row closes the table in ink, over a stronger rule.
 */
export function FigureTable({
  caption,
  columns,
  rows,
  total,
  className = "",
}: {
  /** Read out by screen readers; the heading above usually shows it. */
  caption: string;
  columns: FigureColumn[];
  rows: ReactNode[][];
  total?: ReactNode[];
  className?: string;
}) {
  const align = (column: FigureColumn) =>
    column.numeric ? "text-right tabular-nums whitespace-nowrap" : "text-left";
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full border-collapse text-[14px] leading-snug">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line-strong">
            {columns.map((column) => (
              <th
                key={column.label}
                scope="col"
                className={`pr-6 pb-2.5 align-bottom text-[12px] font-normal text-muted last:pr-0 ${column.numeric ? "text-right" : "text-left"}`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, row) => (
            <tr key={row} className="border-b border-line">
              {cells.map((cell, index) => {
                const Cell = index === 0 ? "th" : "td";
                return (
                  <Cell
                    key={index}
                    scope={index === 0 ? "row" : undefined}
                    className={`py-2.5 pr-6 font-normal text-fg/80 last:pr-0 ${align(columns[index])}`}
                  >
                    {cell}
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
        {total && (
          <tfoot>
            <tr className="border-t border-line-strong">
              {total.map((cell, index) => {
                const Cell = index === 0 ? "th" : "td";
                return (
                  <Cell
                    key={index}
                    scope={index === 0 ? "row" : undefined}
                    className={`py-2.5 pr-6 font-normal text-fg last:pr-0 ${align(columns[index])}`}
                  >
                    {cell}
                  </Cell>
                );
              })}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
