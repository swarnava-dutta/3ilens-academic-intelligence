"use client";

import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  AXIS,
  axisWidth,
  CONTEXT,
  type Domain,
  Empty,
  fmt,
  HGrid,
  INK,
  Legend,
  MUTED,
  nice,
  Plot,
  scale,
  seriesColor,
  type Series,
  SURFACE,
  subjectSeries,
  Text,
  textWidth,
  tipBody,
  token,
  useChart,
} from "./core";

const H = 240;
const TOP = 24;
const BASE = H - 28;

export function LineChart({
  series,
  yDomain,
  unit,
  band,
  insight,
}: {
  series: { name: string; series: Series; points: { x: string; y: number }[] }[];
  yDomain?: Domain;
  unit?: string;
  band?: { x: string; lo: number; hi: number }[];
  /** Optional short explanation beside a wide plot, or below a compact one. */
  insight?: ReactNode;
}) {
  const c = useChart();
  const areaId = `trend${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const xs = [...new Set([...series.flatMap((s) => s.points.map((p) => p.x)), ...(band ?? []).map((b) => b.x)])];
  if (!xs.length) return <Empty />;

  const ys = [...series.flatMap((s) => s.points.map((p) => p.y)), ...(band ?? []).flatMap((b) => [b.lo, b.hi])];
  const domain = yDomain ?? nice(Math.min(...ys), Math.max(...ys));
  const left = axisWidth(domain, unit, 5);
  const labelW = Math.min(Math.max(64, c.w * 0.35), Math.max(...xs.map(textWidth)) + 12);
  const ends = c.w >= 640 && series.length > 1;
  const endW = Math.min(120, Math.max(...series.map((s) => textWidth(s.name))) + 8);
  const x0 = left + 12;
  const x1 = Math.max(x0 + 12, c.w - (ends ? endW + 20 : Math.max(12, labelW / 2)));
  const stepX = xs.length > 1 ? (x1 - x0) / (xs.length - 1) : 0;
  const x = (label: string) => (xs.length > 1 ? x0 + xs.indexOf(label) * stepX : (x0 + x1) / 2);
  const y = scale(domain, [BASE, TOP]);
  const every = Math.ceil(xs.length / Math.max(1, Math.floor((x1 - x0 + stepX) / labelW)));
  const dots = xs.length <= 12;
  const labelEvery = Math.max(1, Math.ceil(xs.length / Math.max(1, Math.floor((x1 - x0) / 56))));
  const active = c.tip?.key;
  // Context below, then S3, S2, S1 so the primary series sits on top.
  const order = [...series].sort((a, b) => rankOf(b.series) - rankOf(a.series));
  const lineColor = (s: (typeof series)[number]) =>
    series.length === 1 && s.series === 1 && subjectSeries(s.name) === undefined ? token("primary") : seriesColor(s.series);
  const area = series.length === 1 && series[0].series !== "context" ? series[0] : null;

  const path = (pts: { x: string; y: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.x)},${y(p.y)}`).join("");
  const labelled = series
    .filter((s) => s.points.length)
    .map((s) => ({ name: s.name, y: y(s.points[s.points.length - 1].y) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < labelled.length; i++) labelled[i].y = Math.max(labelled[i].y, labelled[i - 1].y + 13);

  const summary = series
    .filter((s) => s.points.length)
    .map((s) => {
      const a = s.points[0];
      const b = s.points[s.points.length - 1];
      return `${s.name}: ${fmt(a.y, unit)} at ${a.x}, ${fmt(b.y, unit)} at ${b.x}`;
    })
    .join("; ");

  return (
    <div className="@container min-w-0 space-y-2">
      {series.length > 1 && <Legend items={series.map((s) => ({ label: s.name, color: seriesColor(s.series) }))} />}
      <div className={cn("min-w-0", insight != null && "grid items-center gap-2 @min-[40rem]:grid-cols-[minmax(0,1fr)_minmax(110px,31%)]")}>
      <Plot chart={c} h={H} label={`Line chart. ${summary}.`}>
        <defs>
          <linearGradient id={areaId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={token("highlight")} stopOpacity={0.35} />
            <stop offset="100%" stopColor={token("highlight")} stopOpacity={0.025} />
          </linearGradient>
        </defs>
        <HGrid y={y} domain={domain} x0={left} x1={x1 + 12} unit={unit} n={5} />
        {area && area.points.length > 1 && (
          <path
            d={`${path(area.points)}L${x(area.points[area.points.length - 1].x)},${BASE}L${x(area.points[0].x)},${BASE}Z`}
            fill={`url(#${areaId})`}
          />
        )}
        {band && band.length > 1 && (
          <path
            d={`${path(band.map((b) => ({ x: b.x, y: b.hi })))}${path([...band].reverse().map((b) => ({ x: b.x, y: b.lo }))).replace("M", "L")}Z`}
            fill={CONTEXT}
            fillOpacity={0.18}
          />
        )}
        <line x1={left} x2={x1 + 12} y1={BASE} y2={BASE} stroke={AXIS} shapeRendering="crispEdges" />
        {xs.map((label, i) =>
          i % every ? null : (
            <Text
              key={label}
              x={Math.min(Math.max(x(label), labelW / 2), c.w - labelW / 2)}
              y={BASE + 16}
              width={labelW}
              text={label}
              max={1}
            />
          ),
        )}
        {active !== undefined && (
          <line x1={x(xs[+active])} x2={x(xs[+active])} y1={TOP} y2={BASE} stroke={MUTED} shapeRendering="crispEdges" />
        )}
        {order.map((s) => (
          <g key={s.name} fill={lineColor(s)}>
            <path d={path(s.points)} fill="none" stroke={lineColor(s)} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
            {s.points.map((p) =>
              dots || xs.indexOf(p.x) === active ? (
                <circle key={p.x} cx={x(p.x)} cy={y(p.y)} r={xs.indexOf(p.x) === active ? 5 : 3.5} stroke={SURFACE} strokeWidth={1.5} />
              ) : null,
            )}
            {series.length === 1 && s.points.map((p, i) =>
              i % labelEvery === 0 || i === s.points.length - 1 ? (
                <text
                  key={`value-${p.x}`}
                  x={x(p.x)}
                  y={y(p.y) < TOP + 16 ? y(p.y) + 19 : y(p.y) - 9}
                  textAnchor="middle"
                  fill={INK}
                  fontWeight={600}
                  stroke={SURFACE}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {fmt(p.y, unit)}
                </text>
              ) : null,
            )}
          </g>
        ))}
        {ends &&
          labelled.map((l) => (
            <Text key={l.name} x={x1 + 12} y={l.y} dy="0.32em" width={endW} text={l.name} anchor="start" max={1} fill={INK} />
          ))}
        {xs.map((label, i) => {
          const rows: [string, string, string?][] = series.flatMap((s) => {
            const p = s.points.find((q) => q.x === label);
            return p ? [[s.name, fmt(p.y, unit), lineColor(s)] as [string, string, string]] : [];
          });
          const b = band?.find((q) => q.x === label);
          if (b) rows.push(["Range", `${fmt(b.lo, unit)}–${fmt(b.hi, unit)}`]);
          return (
            <g key={label} {...c.mark(tipBody(label, rows), i)}>
              <rect x={x(label) - Math.max(stepX, 44) / 2} y={TOP} width={Math.max(stepX, 44)} height={BASE - TOP} fill="transparent" />
            </g>
          );
        })}
      </Plot>
      {insight != null && (
        <aside
          aria-label="Trend insight"
          className="min-w-0 rounded-[9px] border border-border-soft bg-success-soft p-2.5 text-xs leading-relaxed text-heading [&_strong]:text-success"
          style={{
            backgroundColor: "var(--color-insight, var(--color-success-soft))",
            borderColor: "var(--color-insight-line, var(--color-border-soft))",
          }}
        >
          {insight}
        </aside>
      )}
      </div>
    </div>
  );
}

const rankOf = (s: Series) => (s === "context" ? 5 : s);
