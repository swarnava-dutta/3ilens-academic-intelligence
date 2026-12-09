"use client";

import { cn } from "@/lib/utils";
import { BANDS } from "./core";

/** Background bands in cool greys of increasing darkness (the band text carries the meaning). */
const SHADES = BANDS;
const pct = (v: number, max: number) => Math.min(100, Math.max(0, max > 0 ? (v / max) * 100 : 0));

/** Keeps an edge label inside the chart: start-aligned near 0, end-aligned near the max. */
function edgeAlign(p: number): string {
  if (p < 12) return "translate-x-0";
  if (p > 88) return "-translate-x-full";
  return "-translate-x-1/2";
}

const fmt = (v: number) => {
  const r = Math.round(v * 10) / 10;
  return `${r < 0 ? "−" : ""}${Number.isInteger(r) ? Math.abs(r) : Math.abs(r).toFixed(1)}`;
};

/**
 * Bullet chart (score vs target): labelled blue bands from 0 to `max`, a green progress track within
 * the band height with its value at the end, a 2 px ink target line with its label above, and an
 * optional batch-median tick (dashed). Drawn in HTML so it reflows to any width; wrap it in ChartFrame
 * for the title and the "Show as table" disclosure.
 */
export function Bullet({
  max,
  value,
  bands,
  target,
  median,
  label,
  className,
}: {
  max: number;
  value: number;
  bands: { label: string; from: number; to: number }[];
  target?: { value: number; label: string } | null;
  median?: { value: number; label: string } | null;
  /** Spoken summary, e.g. "Score 402 of 720, 55.8%, Needs attention; target 504". */
  label: string;
  className?: string;
}) {
  const v = pct(value, max);
  const t = target ? pct(target.value, max) : null;
  const m = median ? pct(median.value, max) : null;
  const ticks = [...new Set([0, ...bands.map((b) => b.to)].map((n) => Math.round(n * 10) / 10))].sort((a, b) => a - b);
  const valueInside = v > 86;
  const useLegend = bands.some((b) => pct(b.to, max) - pct(b.from, max) < 22);
  const bandSummary = bands.map((b) => `${b.label} ${fmt(b.from)} to ${fmt(b.to)}`).join("; ");
  return (
    <div role="img" aria-label={bandSummary ? `${label}; Bands: ${bandSummary}` : label} className={cn("min-w-0 w-full max-w-full select-none text-xs [print-color-adjust:exact]", className)}>
      <div className="relative mb-1 h-5 leading-4" aria-hidden>
        {target && t !== null ? (
          <span
            className={cn("absolute bottom-0 max-w-[45%] truncate font-semibold leading-4 text-heading", edgeAlign(t))}
            style={{ left: `${t}%` }}
            title={target.label}
          >
            {target.label}
          </span>
        ) : null}
      </div>
      <div className="relative h-10 rounded-control bg-table-head" aria-hidden>
        {bands.map((b, i) => (
          <div
            key={`${b.label}-${i}`}
            className={cn("absolute inset-y-0", i === 0 && "rounded-l-control", i === bands.length - 1 && "rounded-r-control")}
            style={{
              left: `${pct(b.from, max)}%`,
              width: `${pct(b.to, max) - pct(b.from, max)}%`,
              background: SHADES[Math.min(i, SHADES.length - 1)],
            }}
          />
        ))}
        <div className="absolute top-1/2 left-0 h-[9px] -translate-y-1/2 rounded-full bg-track" style={{ width: `${v}%` }} />
        <span
          className={cn(
            "absolute top-1/2 -translate-y-1/2 rounded-[3px] bg-surface px-1 text-sm font-semibold whitespace-nowrap text-heading tabular-nums",
            valueInside ? "-translate-x-full" : "translate-x-1",
          )}
          style={{ left: `${v}%` }}
        >
          {fmt(value)}
        </span>
        {m !== null ? (
          <div
            className="absolute -inset-y-0.5 w-0 border-l-2 border-dashed border-heading"
            style={{ left: `${m}%` }}
            title={median?.label}
          />
        ) : null}
        {t !== null ? <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-heading" style={{ left: `${t}%` }} /> : null}
      </div>
      <div className="relative mt-1 h-4 text-fg-muted tabular-nums" aria-hidden>
        {ticks.map((n) => (
          <span key={n} className={cn("absolute top-0 whitespace-nowrap", edgeAlign(pct(n, max)))} style={{ left: `${pct(n, max)}%` }}>
            {fmt(n)}
          </span>
        ))}
      </div>
      {useLegend ? (
        <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-heading" aria-hidden>
          {bands.map((b, i) => (
            <li key={`${b.label}-${i}`} className="inline-flex items-center gap-1.5 whitespace-nowrap leading-4 tabular-nums">
              <span className="size-2.5 shrink-0 rounded-sm border border-line-strong" style={{ background: SHADES[Math.min(i, SHADES.length - 1)] }} />
              <span>{b.label} {fmt(b.from)}–{fmt(b.to)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="relative mt-0.5 h-4 text-heading" aria-hidden>
          {bands.map((b, i) => (
            <span
              key={`${b.label}-${i}`}
              className="absolute top-0 whitespace-nowrap px-0.5 text-center leading-4"
              style={{ left: `${pct(b.from, max)}%`, width: `${pct(b.to, max) - pct(b.from, max)}%` }}
              title={b.label}
            >
              {b.label}
            </span>
          ))}
        </div>
      )}
      {median && m !== null ? (
        <p className="mt-1 flex items-center gap-1.5 text-fg-muted" aria-hidden>
          <span className="inline-block h-3 w-0 border-l-2 border-dashed border-heading" />
          {median.label}
        </p>
      ) : null}
    </div>
  );
}
