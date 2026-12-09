"use client";

import type { ReactNode } from "react";
import { ChartNoAxesCombined, ChevronRight } from "lucide-react";
import { focusRing, td, th, tr } from "@/components/ui/styles";
import { cn } from "@/lib/utils";
import { Legend, seriesColor, type Series } from "./core";

type Table = { columns: string[]; rows: (string | number)[][] };

// Numbers, and number-like text ("55.8%", "−8", "26/45", "+3 pts"), are right-aligned.
const NUMERIC = /^[+−-]?\d[\d.,]*(?:%|\/\d+| pts| h)?(?: \(.*\))?$/;

/**
 * "Show as table": the chart's values as a plain table under a disclosure, so nothing is read from
 * colour or hover alone. Collapsed by default and skipped in print.
 */
export function DataTable({ table, className }: { table: Table; className?: string }) {
  if (!table.rows.length) return null;
  const numeric = (j: number) => {
    const v = table.rows[0]?.[j];
    return typeof v === "number" || (typeof v === "string" && NUMERIC.test(v));
  };
  return (
    <details className={cn("group text-xs print:hidden", className)}>
      <summary
        className={cn(
          "inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-control font-semibold text-primary min-[701px]:min-h-8",
          "transition-colors duration-150 ease-out hover:text-primary-hover motion-reduce:transition-none [&::-webkit-details-marker]:hidden",
          focusRing,
        )}
      >
        <ChevronRight aria-hidden size={16} strokeWidth={1.75} className="group-open:rotate-90 motion-reduce:transition-none" />
        <span className="group-open:hidden">Show as table</span>
        <span className="hidden group-open:inline">Hide table</span>
      </summary>
      <div className="mt-1 max-w-full overflow-x-auto rounded-[7px] border border-border-soft">
        <table className="w-full tabular-nums">
          <thead>
            <tr>
              {table.columns.map((c, j) => (
                <th key={j} scope="col" className={cn(th, "whitespace-normal", numeric(j) && "text-right")}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i} className={tr}>
                {r.map((v, j) =>
                  j === 0 ? (
                    <th key={j} scope="row" className={cn(td, "text-left font-semibold sm:whitespace-nowrap")}>
                      {v}
                    </th>
                  ) : (
                    <td key={j} className={cn(td, numeric(j) && "text-right")}>
                      {v}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/**
 * A chart inside a panel: the panel is the frame, so this adds no border or box. An h3 title, an
 * optional one-line takeaway, the legend above the plot, then "Show as table".
 */
export function ChartFrame({
  title,
  takeaway,
  legend,
  table,
  titleClassName,
  className,
  children,
}: {
  title: string;
  takeaway?: string;
  legend?: { label: string; series: Series }[];
  table?: Table;
  /** Overrides the title's look (e.g. a quieter caption above a hero chart). */
  titleClassName?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <figure className={cn("min-w-0 space-y-3", className)}>
      <figcaption className="space-y-1.5">
        <h3 className={cn("flex items-center gap-2 border-b border-border-soft pb-1.5 text-base font-bold tracking-tight text-heading", titleClassName)}>
          <ChartNoAxesCombined aria-hidden className="size-4 shrink-0 text-kpi-icon" strokeWidth={1.75} />
          {title}
        </h3>
        {takeaway && <p className="text-dense text-fg-muted">{takeaway}</p>}
      </figcaption>
      {legend && legend.length > 0 && (
        <Legend items={legend.map((d) => ({ label: d.label, color: seriesColor(d.series) }))} />
      )}
      {children}
      {table && <DataTable table={table} />}
    </figure>
  );
}
