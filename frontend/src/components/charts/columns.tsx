"use client";

import type { ReactNode } from "react";
import {
  AXIS,
  axisWidth,
  bar,
  CONTEXT,
  type Domain,
  Empty,
  HGrid,
  INK,
  nice,
  Plot,
  scale,
  SERIES,
  Text,
  textWidth,
  tipBody,
  token,
  useChart,
} from "./core";

type Col = { label: string; value: number; color: string; tip: ReactNode; note?: string };

const H = 220;
const TOP = 22;
const BASE = H - 36;

/** Vertical bars on one baseline. `flush` packs them 2px apart, histogram style. */
function ColumnPlot({ cols, domain, unit, label, flush, int }: {
  cols: Col[];
  domain: Domain;
  unit?: string;
  label: string;
  flush?: boolean;
  int?: boolean;
}) {
  const c = useChart();
  const visibleCols = cols.filter((d) => Number.isFinite(d.value));
  if (!visibleCols.length) return <Empty />;
  const safeDomain: Domain = domain.every(Number.isFinite) && domain[1] > domain[0] ? domain : [0, 1];
  const left = axisWidth(safeDomain, unit, 4);
  const y = scale(safeDomain, [BASE, TOP]);
  const band = Math.max(0, c.w - left - 4) / visibleCols.length;
  const bw = Math.max(0, flush ? band - 2 : Math.min(band * 0.6, 36));
  const zero = y(Math.min(Math.max(0, safeDomain[0]), safeDomain[1]));
  return (
    <Plot chart={c} h={H} label={label}>
      <rect x={left} y={TOP} width={Math.max(0, c.w - left)} height={BASE - TOP} rx={5} fill={token("table-head")} fillOpacity={0.25} />
      <HGrid y={y} domain={safeDomain} x0={left} x1={c.w} unit={unit} n={4} int={int} />
      {visibleCols.map((d, i) => {
        const cx = left + band * (i + 0.5);
        const top = y(d.value);
        const half = textWidth(d.note ?? "") / 2;
        return (
          <g key={i} {...c.mark(d.tip)}>
            <rect x={cx - band / 2} width={band} height={H} fill="transparent" />
            <path
              d={bar(cx - bw / 2, Math.min(zero, top), bw, Math.abs(zero - top), d.value < 0 ? "bottom" : "top")}
              fill={d.color}
            />
            {d.note && (
              <text
                x={Math.min(Math.max(cx, left + half), c.w - half)}
                y={Math.min(zero, top) - 6}
                textAnchor="middle"
                fill={INK}
                fontWeight={600}
              >
                {d.note}
              </text>
            )}
            <Text x={cx} y={BASE + 15} width={Math.max(0, band - 2)} text={d.label} />
          </g>
        );
      })}
      <line x1={left} x2={c.w} y1={zero} y2={zero} stroke={AXIS} shapeRendering="crispEdges" />
    </Plot>
  );
}

export function Histogram({
  bins,
  markerIndex,
  markerLabel,
}: {
  bins: { label: string; count: number }[];
  markerIndex?: number;
  markerLabel?: string;
}) {
  const data = bins
    .map((b, index) => ({ ...b, index }))
    .filter((b) => Number.isFinite(b.count) && b.count >= 0);
  if (!data.length) return <Empty />;
  const total = data.reduce((s, b) => s + b.count, 0);
  const marked = data.find((b) => b.index === markerIndex);
  return (
    <ColumnPlot
      cols={data.map((b) => ({
        label: b.label,
        value: b.count,
        color: b.index === markerIndex ? SERIES[0] : CONTEXT,
        tip: tipBody(b.label, [["Count", String(b.count)]]),
        note: b.index === markerIndex && markerLabel ? markerLabel : data.length <= 12 ? String(b.count) : undefined,
      }))}
      domain={nice(0, Math.max(...data.map((b) => b.count)))}
      label={
        `Histogram of ${total} across ${data.length} bins.` +
        (marked ? ` ${markerLabel ?? "Marked bin"}: ${marked.label}.` : "")
      }
      flush
      int
    />
  );
}
