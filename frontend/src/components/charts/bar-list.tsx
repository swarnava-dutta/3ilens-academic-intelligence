"use client";

import { Empty, fmt, Frame, seriesColor, tipBody, toneColor, useChart, type Series, type Tone } from "./core";

const pct = (v: number, max: number) => `${Math.min(100, Math.max(0, (v / (max || 1)) * 100))}%`;

/**
 * Meter list: name, a rounded 9 px track, value. A dark target tick has a white gap on each side.
 * Subjects keep their series colour; state bars keep their tone; general progress uses the green track.
 * Under 32rem of container width the bar drops below the name.
 */
export function BarList({
  items,
  unit,
}: {
  items: {
    label: string;
    value: number;
    max: number;
    target?: number;
    tone?: Tone;
    /** Subject slot (1 Physics ... 4 Zoology); use it when the rows are subjects. */
    series?: Series;
    valueLabel?: string;
  }[];
  unit?: string;
}) {
  const c = useChart();
  if (!items.length) return <Empty />;
  return (
    <Frame chart={c} className="@container">
      <ul className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 @lg:grid-cols-[fit-content(15rem)_minmax(0,1fr)_auto]">
        {items.map((d, i) => {
          const value = d.valueLabel ?? fmt(d.value, unit);
          const rows: [string, string][] = [["Value", `${value} of ${fmt(d.max, unit)}`]];
          if (d.target !== undefined) rows.push(["Target", fmt(d.target, unit)]);
          return (
            <li
              key={i}
              {...c.mark(tipBody(d.label, rows))}
              className="col-span-full grid min-w-0 grid-cols-subgrid items-center gap-y-1.5 border-b border-border-soft py-2 text-dense last:border-b-0"
            >
              <span className="min-w-0 break-words text-heading">{d.label}</span>
              <span className="text-right font-semibold text-heading tabular-nums @lg:order-last">{value}</span>
              <span aria-hidden className="relative col-span-full h-[9px] rounded-full bg-table-head @lg:col-span-1">
                <span
                  className={`absolute inset-y-0 left-0 rounded-full ${!d.series && (!d.tone || d.tone === "default" || d.tone === "good") ? "bg-track" : ""}`}
                  style={{
                    width: pct(d.value, d.max),
                    backgroundColor: d.series ? seriesColor(d.series) : d.tone && d.tone !== "default" && d.tone !== "good" ? toneColor(d.tone) : undefined,
                  }}
                />
                {d.target !== undefined && (
                  <span
                    aria-hidden
                    className="absolute -inset-y-1 w-[3px] -translate-x-1/2 bg-surface"
                    style={{ left: pct(d.target, d.max) }}
                  >
                    <span className="mx-auto block h-full w-px bg-heading" />
                  </span>
                )}
              </span>
              <span className="sr-only">of {fmt(d.max, unit)}{d.target !== undefined ? `; target ${fmt(d.target, unit)}` : ""}</span>
            </li>
          );
        })}
      </ul>
    </Frame>
  );
}
