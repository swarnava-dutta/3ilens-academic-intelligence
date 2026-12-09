"use client";

import {
  type Domain,
  Empty,
  extremes,
  fmt,
  INK_900,
  SURFACE,
  Plot,
  SEQUENTIAL,
  Text,
  textWidth,
  tipBody,
  token,
  useChart,
} from "./core";

const CELL = 40;

/** Step of the 5-step sequential ramp for t in 0..1. */
const stepOf = (t: number) => Math.min(SEQUENTIAL.length - 1, Math.floor(t * SEQUENTIAL.length));

/** Ramp key above the strip: the low value, the five steps, the high value. */
function RampKey({ lo, hi, format }: { lo: number; hi: number; format: (v: number) => string }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
      <span className="tabular-nums">{format(lo)}</span>
      <span aria-hidden className="flex gap-0.5">
        {SEQUENTIAL.map((c) => (
          <span key={c} className="h-3 w-4 rounded-[3px]" style={{ background: c }} />
        ))}
      </span>
      <span className="tabular-nums">{format(hi)}</span>
      <span className="sr-only">Darker cells are higher.</span>
    </p>
  );
}

export function HeatStrip({
  cells,
  domain,
  format = (v) => fmt(v),
}: {
  cells: { label: string; value: number }[];
  domain?: Domain;
  format?: (v: number) => string;
}) {
  const c = useChart();
  if (!cells.length) return <Empty />;
  const values = cells.map((d) => d.value);
  const [lo, hi] = domain ?? [Math.min(...values), Math.max(...values)];
  // Long lists get small cells with the label inside and the value in the tooltip.
  const dense = cells.length > 40;
  const cellH = dense ? 44 : CELL;
  // Phones get several rows rather than cells too narrow to label.
  const perRow = c.w ? Math.max(1, Math.min(cells.length, Math.floor(c.w / (dense ? 40 : 64)))) : cells.length;
  const cw = c.w / perRow;
  const rowH = dense ? cellH + 2 : CELL + 40;
  const active = c.tip?.key;
  return (
    <div className="space-y-2">
      <RampKey lo={lo} hi={hi} format={format} />
      <Plot
        chart={c}
        h={Math.ceil(cells.length / perRow) * rowH - (dense ? 2 : 6)}
        label={`Heat strip of ${cells.length} cells, darker is higher. ${extremes(cells, format)}`}
      >
        {cells.map((d, i) => {
          const s = stepOf(Math.min(1, Math.max(0, (d.value - lo) / (hi - lo || 1))));
          const text = format(d.value);
          const inside = dense ? d.label : text;
          const x = (i % perRow) * cw;
          const y = Math.floor(i / perRow) * rowH;
          const on = active === i;
          return (
            <g key={i} {...c.mark(tipBody(d.label, [["Value", text]]), i)}>
              <rect x={x} y={y} width={cw} height={rowH} fill="transparent" />
              <rect
                x={x + 1}
                y={y}
                width={Math.max(cw - 2, 1)}
                height={cellH}
                rx={5}
                fill={SEQUENTIAL[s]}
                stroke={on ? INK_900 : "none"}
                strokeWidth={2}
              />
              {textWidth(inside) + 8 <= cw - 2 && (
                <text
                  x={x + cw / 2}
                  y={y + cellH / 2}
                  dy="0.32em"
                  textAnchor="middle"
                  fontWeight={600}
                  fill={s >= 3 ? SURFACE : INK_900}
                  stroke={s >= 3 ? token("heading") : undefined}
                  strokeWidth={s >= 3 ? 2 : undefined}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {inside}
                </text>
              )}
              {!dense && <Text x={x + cw / 2} y={y + CELL + 14} width={cw - 4} text={d.label} />}
            </g>
          );
        })}
      </Plot>
    </div>
  );
}
