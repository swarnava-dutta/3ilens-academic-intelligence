"use client";

import { useMemo, useState } from "react";
import { CircleCheck, Table2, ChartNoAxesCombined } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { Tag } from "@/components/ui/tag";
import { pct1 } from "@/lib/format";
import type { TrendPoint } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt, fmtDate, fmtShortDate } from "./format";
import { dayText, Disclosure, SMALL_GROUP } from "./owner-ui";
import { AXIS, GRID, MUTED, Plot, SURFACE, useChart } from "@/components/charts/core";
import { Disclosure as Fold } from "@/components/ui/disclosure";
import { btn } from "@/components/ui/styles";
import { Panel } from "@/components/ui/panel";
import { trendByGroup, type TrendGroup } from "./scope";
import { EmptyNote } from "./states";

/** The chart series colours in fixed order; dashed lines distinguish repeated colours. */
const SERIES = [1, 2, 3, 4].map((n) => `var(--color-series-${n})`);
/** Chart text, gridlines and baseline use the shared semantic chart tokens. */
const AXIS_TEXT = MUTED;
const BASE = AXIS;
type Shape = "circle" | "square" | "triangle" | "diamond";
const DAY = 86_400_000;

// Drawn at the container's true width (text stays 12 px). No direct end labels (they sat beside
// other batches' points): the legend carries each batch's latest value.
const H = 280;
const M = { top: 16, right: 24, bottom: 34, left: 48 };
const PH = H - M.top - M.bottom;

function Marker({
  shape,
  x,
  y,
  color,
  r = 4.5,
  hollow = false,
}: {
  shape: Shape;
  x: number;
  y: number;
  color: string;
  r?: number;
  hollow?: boolean;
}) {
  const common = {
    style: hollow ? { fill: "var(--color-surface)", stroke: color } : { fill: color, stroke: "var(--color-surface)" },
    strokeWidth: 2,
  };
  if (shape === "square") return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1} {...common} />;
  if (shape === "triangle")
    return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y + r} ${x - r - 1},${y + r}`} {...common} />;
  if (shape === "diamond")
    return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y} ${x},${y + r + 1} ${x - r - 1},${y}`} {...common} />;
  return <circle cx={x} cy={y} r={r} {...common} />;
}

interface Series {
  batchId: number;
  name: string;
  color: string;
  shape: Shape;
  dash?: string;
  points: TrendPoint[];
  /** Two or more whole-class sittings, so a line joins them (else the legend shows a marker only). */
  joined: boolean;
  /** Newest whole-class sitting (else the newest sitting). */
  last: TrendPoint;
}


const isMain = (p: TrendPoint) => p.main !== false;
const dayMs = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).getTime();

function tip(p: TrendPoint): string {
  const marks = p.max_marks ? `, out of ${fmt(p.max_marks, 0)} marks` : "";
  const main = isMain(p) ? "" : ", small group, not joined";
  return `${p.batch_name}, ${p.test_name}, ${fmtDate(p.date)}: ${pct1(p.average_pct)} average, ${p.students} student${p.students === 1 ? "" : "s"}${marks}${main}`;
}

/**
 * Every sitting per batch on a time axis (x proportional to the date). Lines join only main
 * (3+ student) sittings of a batch; smaller sittings are hollow markers on their own. The legend
 * names each batch with its latest whole-class value. With `groups` (batch id to branch) the chart
 * draws one series per branch instead, its batches averaged per date; the table still lists every
 * sitting. Below md the list view is shown by default.
 */
export function TrendChart({ trend, groups }: { trend: TrendPoint[]; groups?: Map<number, TrendGroup> }) {
  const [view, setView] = useState<"auto" | "chart" | "table">("auto");
  const [all, setAll] = useState(false);
  const c = useChart();
  const PW = c.w - M.left - M.right;

  const { series, t0, t1 } = useMemo(() => {
    const raw = (trend ?? []).filter((p) => p && typeof p.average_pct === "number" && p.date);
    const valid = groups ? trendByGroup(raw, groups) : raw;
    const byBatch = new Map<number, TrendPoint[]>();
    for (const p of valid) {
      const list = byBatch.get(p.batch_id) ?? [];
      list.push(p);
      byBatch.set(p.batch_id, list);
    }
    // Colour follows the batch id (stable), never the rank.
    const ids = [...byBatch.keys()].sort((a, b) => a - b);
    const series: Series[] = ids.map((id, i) => {
      const points = (byBatch.get(id) ?? []).slice().sort((a, b) => a.date.localeCompare(b.date));
      const mains = points.filter(isMain);
      return {
        batchId: id,
        name: points[0]?.batch_name ?? `Batch ${id}`,
        color: SERIES[i % SERIES.length],
        // Later batches use dashed lines when the series colours repeat.
        shape: "circle" as Shape,
        dash: i >= SERIES.length ? `${4 + Math.floor(i / SERIES.length) * 2} 3` : undefined,
        points,
        joined: mains.length > 1,
        last: mains[mains.length - 1] ?? points[points.length - 1],
      };
    });
    const times = valid.map((p) => dayMs(p.date));
    return { series, t0: Math.min(...times), t1: Math.max(...times) };
  }, [trend, groups]);
  const unit = groups ? "branch" : "batch";

  const span = t1 - t0;
  const x = (iso: string) => M.left + (span <= 0 ? PW / 2 : ((dayMs(iso) - t0) / span) * PW);
  const y = (v: number) => M.top + PH - (Math.min(100, Math.max(0, v)) / 100) * PH;
  const markerX = new Map<TrendPoint, number>();
  const sameDay = new Map<string, TrendPoint[]>();
  for (const s of series) for (const p of s.points) {
    const day = p.date.slice(0, 10);
    sameDay.set(day, [...(sameDay.get(day) ?? []), p]);
  }
  for (const points of sameDay.values()) {
    const ordered = points.slice().sort((a, b) => a.average_pct - b.average_pct);
    const groups: TrendPoint[][] = [];
    for (const p of ordered) {
      const group = groups[groups.length - 1];
      if (group && Math.abs(y(group[group.length - 1].average_pct) - y(p.average_pct)) < 12) group.push(p);
      else groups.push([p]);
    }
    for (const group of groups) group.forEach((p, i) => markerX.set(p, x(p.date) + (i - (group.length - 1) / 2) * 12));
  }
  const px = (p: TrendPoint) => markerX.get(p) ?? x(p.date);

  // Date ticks at a step that fits the span (proportional, so equal gaps mean equal time).
  const spanDays = span / DAY;
  const step = spanDays <= 14 ? 2 : spanDays <= 60 ? 7 : spanDays <= 150 ? 14 : 30;
  const ticks: number[] = [];
  if (span > 0) for (let t = t0; t <= t1 + DAY / 2; t += step * DAY) ticks.push(t);
  else if (Number.isFinite(t0)) ticks.push(t0);

  const ordered = (trend ?? [])
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || a.batch_name.localeCompare(b.batch_name));
  const rows = all ? ordered : ordered.slice(0, 5);
  const hasSmall = series.some((s) => s.points.some((p) => !isMain(p)));

  if (series.length === 0) {
    return <EmptyNote>Sittings appear once a batch has graded sheets on at least one test.</EmptyNote>;
  }

  const table = (
    <div id="owner-trend-rows" className="min-w-0">
      <DataTable columns={[
        { key: "batch", header: "Batch", cell: (p) => p.batch_name },
        { key: "date", header: "Date", cell: (p) => dayText(p.date), sortValue: (p) => p.date },
        { key: "test", header: "Paper", cell: (p) => p.test_name },
        { key: "average", header: "Observed score", align: "right", cell: (p) => pct1(p.average_pct), sortValue: (p) => p.average_pct },
        { key: "students", header: "Students", align: "right", cell: (p) => p.students, sortValue: (p) => p.students },
        { key: "marks", header: "Max marks", align: "right", cell: (p) => p.max_marks ? fmt(p.max_marks, 0) : "\u2014" },
        { key: "scope", header: "Scope", cell: (p) => isMain(p) ? <Tag tone="neutral" icon={CircleCheck}>Whole class</Tag> : <Tag tone="neutral">Small group</Tag> },
      ]} rows={rows} rowKey={(p) => [p.batch_id, p.date, p.rubric_id ?? p.test_name].join("-")}
        caption="Observed score per sitting: batch, paper, date, students and marks" />
    </div>
  );

  const chart = (
    <div className="w-full">
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-fg" aria-label="Legend">
        {series.map((s) => (
          <li key={s.batchId} className="inline-flex items-center gap-1.5">
            <svg width="22" height="12" aria-hidden>
              {s.joined ? <line x1="1" y1="6" x2="21" y2="6" style={{ stroke: s.color }} strokeWidth="1.7" strokeDasharray={s.dash} /> : null}
              <Marker shape={s.shape} x={11} y={6} color={s.color} r={3.5} />
            </svg>
            <span className="font-medium text-heading">{s.name}</span>
            <span className="tabular-nums text-fg-muted" title={tip(s.last)}>
              latest {pct1(s.last.average_pct)} ({dayText(s.last.date)}
              {isMain(s.last) ? "" : `, ${s.last.students} student${s.last.students === 1 ? "" : "s"}`})
            </span>
          </li>
        ))}
        {hasSmall ? (
          <li className="inline-flex items-center gap-1.5 text-fg-muted">
            <svg width="12" height="12" aria-hidden>
              <circle cx={6} cy={6} r={3.5} fill={SURFACE} stroke={BASE} strokeWidth={2} />
            </svg>
            Hollow: fewer than {SMALL_GROUP} students, not joined
          </li>
        ) : null}
      </ul>
      <div className="mt-2">
      <Plot
        chart={c}
        h={H}
        label={`Average percentage per sitting for ${series.length} ${unit === "branch" ? "branches" : "batches"} from ${fmtDate(new Date(t0).toISOString())} to ${fmtDate(new Date(t1).toISOString())}. ${series
          .map((s) => `${s.name}: latest ${pct1(s.last.average_pct)} on ${dayText(s.last.date)}`)
          .join("; ")}. Use the arrow keys to read each sitting; the table view lists every value.`}
      >
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={M.left} x2={M.left + PW} y1={y(v)} y2={y(v)} stroke={v === 0 ? BASE : GRID} strokeWidth={1} />
            <text x={M.left - 6} y={y(v) + 4} textAnchor="end" fill={AXIS_TEXT}>
              {v}%
            </text>
          </g>
        ))}
        {ticks.map((t) => {
          const iso = new Date(t).toISOString().slice(0, 10);
          const tx = M.left + (span <= 0 ? PW / 2 : ((t - t0) / span) * PW);
          return (
            <g key={t}>
              <line x1={tx} x2={tx} y1={M.top + PH} y2={M.top + PH + 4} stroke={BASE} />
              <text x={tx} y={H - 12} textAnchor="middle" fill={AXIS_TEXT}>
                {fmtShortDate(iso)}
              </text>
            </g>
          );
        })}
        {series.map((s) => {
          const mains = s.points.filter(isMain);
          return (
            <g key={s.batchId}>
              {mains.length > 1 ? (
                <polyline
                  points={mains.map((p) => `${px(p)},${y(p.average_pct)}`).join(" ")}
                  fill="none"
                  style={{ stroke: s.color }}
                  strokeWidth={1.7}
                  strokeDasharray={s.dash}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ) : null}
              {s.points.map((p, i) => (
                <g key={`${p.date}-${p.test_name}-${i}`} {...c.mark(tip(p))}>
                  <circle cx={px(p)} cy={y(p.average_pct)} r={7} fill="transparent" />
                  <Marker shape={s.shape} x={px(p)} y={y(p.average_pct)} color={s.color} hollow={!isMain(p)} />
                </g>
              ))}
            </g>
          );
        })}
      </Plot>
      </div>
      <Fold summary="About this chart" className="mt-2">
        <p className="pb-1 text-xs text-fg-muted">
          Each line joins one {unit}&apos;s whole-class sittings ({SMALL_GROUP}+ students) in time order{groups ? ", its batches averaged per date" : ""}. The sittings can be
          different papers sat by different students, so read a line as indicative, not as one group&apos;s trajectory.
          Hover a point, or focus the chart and use the arrow keys, for the test, date and group size. Nearby points on the same date are spread horizontally for readability.
        </p>
      </Fold>
    </div>
  );

  return (
    <Panel title="Performance trend" icon={ChartNoAxesCombined} description={groups ? "Average % of maximum marks per branch and date (its batches' sittings combined), on a time axis." : "Average % of maximum marks per sitting (one test in one batch), on a time axis."} action={
      <div className="flex flex-wrap items-center gap-2">
        {view === "auto" ? (
          <>
            <button type="button" onClick={() => setView("table")} className={cn(btn.quiet, "hidden md:inline-flex")}>
              <Table2 className="size-4" aria-hidden /> View as table
            </button>
            <button type="button" onClick={() => setView("chart")} className={cn(btn.quiet, "md:hidden")}>
              <ChartNoAxesCombined className="size-4" aria-hidden /> View as chart
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setView(view === "table" ? "chart" : "table")}
            className={btn.quiet}
          >
            {view === "table" ? <ChartNoAxesCombined className="size-4" aria-hidden /> : <Table2 className="size-4" aria-hidden />}{view === "table" ? "View as chart" : "View as table"}
          </button>
        )}
      </div>
    } bodyClassName="space-y-3">
      {view === "auto" ? (
        <><div className="hidden max-w-full overflow-x-auto md:block"><div className="min-w-[560px]">{chart}</div></div><div className="md:hidden">{table}</div></>
      ) : view === "table" ? (
        table
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[560px]">{chart}</div>
        </div>
      )}
      {view !== "chart" && ordered.length > 5 ? <Disclosure open={all} onToggle={() => setAll((v) => !v)} controls="owner-trend-rows" className={view === "auto" ? "md:hidden" : undefined}>{all ? "Show fewer" : "View all " + ordered.length + " sittings"}</Disclosure> : null}
    </Panel>
  );
}
