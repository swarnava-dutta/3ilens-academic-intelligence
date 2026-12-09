"use client";

import { ChartScatter } from "lucide-react";
import { AXIS, INK_900, MUTED, Plot, SURFACE, tipBody, useChart } from "@/components/charts/core";
import { AT_RISK_BELOW, ON_TRACK_FROM, URGENCY_LABELS } from "@/components/shared/urgency-badge";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/states";
import { focusRing } from "@/components/ui/styles";
import type { RosterRow, Urgency } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtMarks, pct0, URGENCY_DOT, URGENCY_COLOR } from "./format";

const H = 120;
const TOP = 22; // room for the cut-off labels
const BASE = H - 24; // baseline; tick labels sit under it
const PAD = 8;
const R = 5; // 10 px dots
const STEP = 11; // dot pitch when stacked

const ORDER: Urgency[] = ["at_risk", "needs_attention", "on_track"];
const AXIS_TEXT = MUTED;
/** Reference lines: 1 px dashed fg-muted. */
const REF = MUTED;
const BASELINE = AXIS;

type Dot = { row: RosterRow; pct: number; urgency: Urgency };

/** Dot plot of every graded student's latest score on 0-100%, stacked where dots would overlap,
 * with the two urgency cut-offs as dashed reference lines. */
function SpreadPlot({ dots }: { dots: Dot[] }) {
  const c = useChart();
  const x0 = PAD;
  const x1 = Math.max(c.w - PAD, x0 + 1);
  const x = (v: number) => x0 + (Math.min(100, Math.max(0, v)) / 100) * (x1 - x0);
  const maxStack = Math.max(1, Math.floor((BASE - TOP - 4) / STEP));

  // Bin by pixel so dots never overlap; lowest score at the bottom of each stack.
  const bins = new Map<number, Dot[]>();
  for (const d of [...dots].sort((a, b) => a.pct - b.pct)) {
    const k = Math.round(x(d.pct) / STEP);
    bins.set(k, [...(bins.get(k) ?? []), d]);
  }

  const counts = ORDER.map((u) => `${dots.filter((d) => d.urgency === u).length} ${URGENCY_LABELS[u].toLowerCase()}`);
  const pcts = dots.map((d) => d.pct);
  const label =
    `Latest scores of ${dots.length} students on a 0 to 100% scale: ${counts.join(", ")}. ` +
    `Lowest ${pct0(Math.min(...pcts))}, highest ${pct0(Math.max(...pcts))}. ` +
    `Cut-offs at ${AT_RISK_BELOW}% and ${ON_TRACK_FROM}%.`;

  return (
    <Plot chart={c} h={H} label={label}>
      {[0, 25, 50, 75, 100].map((t) => (
        <text key={t} x={x(t)} y={BASE + 16} textAnchor={t === 0 ? "start" : t === 100 ? "end" : "middle"} fill={AXIS_TEXT}>
          {t}%
        </text>
      ))}
      {[AT_RISK_BELOW, ON_TRACK_FROM].map((t) => (
        <line key={t} x1={x(t)} x2={x(t)} y1={TOP - 6} y2={BASE} stroke={REF} strokeDasharray="3 3" shapeRendering="crispEdges" />
      ))}
      {/* Direct labels on the two cut-offs: what lies left of 55% and right of 70%. */}
      <text x={x(AT_RISK_BELOW) - 6} y={TOP - 8} textAnchor="end" fill={AXIS_TEXT}>
        At risk below {AT_RISK_BELOW}%
      </text>
      <text x={x(ON_TRACK_FROM) + 6} y={TOP - 8} textAnchor="start" fill={AXIS_TEXT}>
        On track {ON_TRACK_FROM}%+
      </text>
      <line x1={x0} x2={x1} y1={BASE} y2={BASE} stroke={BASELINE} shapeRendering="crispEdges" />
      {[...bins.entries()].map(([k, list]) => {
        const over = list.length > maxStack;
        const drawn = over ? list.slice(0, maxStack - 1) : list;
        const cx = list.reduce((s, d) => s + x(d.pct), 0) / list.length;
        return (
          <g key={k}>
            {drawn.map((d, i) => (
              <circle
                key={`${d.row.student_ref}:${d.row.is_demo}`}
                cx={cx}
                cy={BASE - R - 2 - i * STEP}
                r={R}
                fill={URGENCY_COLOR[d.urgency]}
                stroke={SURFACE}
                strokeWidth={1.5}
                {...c.mark(
                  tipBody(d.row.student_name, [
                    ["Score", `${fmtMarks(d.row.latest?.score)}/${fmtMarks(d.row.latest?.total_marks)}, ${pct0(d.pct)}`],
                    ["Status", URGENCY_LABELS[d.urgency], URGENCY_COLOR[d.urgency]],
                  ]),
                  `${k}:${i}`,
                )}
              />
            ))}
            {over ? (
              <text x={cx} y={BASE - 2 - (maxStack - 1) * STEP - 2} textAnchor="middle" fill={INK_900} fontWeight={600}>
                +{list.length - drawn.length}
              </text>
            ) : null}
          </g>
        );
      })}
    </Plot>
  );
}

/** "Where scores sit": every graded student's latest score against the urgency cut-offs, with a
 * legend underneath whose keys filter the roster. The counts are in the dots, the summary band and
 * the roster's status control, so the legend does not print them again (screen readers hear them). */
export function ScoreSpread({
  rows,
  active,
  onPick,
}: {
  rows: RosterRow[];
  /** The roster's status filter, if any. */
  active: Urgency | null;
  onPick: (urgency: Urgency) => void;
}) {
  const dots: Dot[] = rows.flatMap((row) => (row.latest ? [{ row, pct: row.latest.pct, urgency: row.latest.urgency }] : []));
  const ungraded = rows.length - dots.length;
  return (
    <Panel
      icon={ChartScatter}
      title="Where Scores Sit"
      description="Latest paper each · 2+ chapters below 40% moves a student down a level"
    >
      {dots.length === 0 ? (
        <EmptyState title="No graded scores yet." body="Scores appear here once a sheet in this batch and test is marked." />
      ) : (
        <>
          <SpreadPlot dots={dots} />
          <ul className="mt-3 flex flex-wrap gap-x-1 gap-y-0.5 border-t border-line-soft pt-2" aria-label="Students by status">
            {ORDER.map((u) => {
              const n = dots.filter((d) => d.urgency === u).length;
              const on = active === u;
              return (
                <li key={u}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => onPick(u)}
                    disabled={n === 0}
                    className={cn(
                      "flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-left text-dense text-fg transition-colors duration-150 ease-out sm:min-h-8",
                      "not-disabled:hover:bg-canvas disabled:cursor-default aria-pressed:bg-accent-50 aria-pressed:text-accent-800",
                      focusRing,
                    )}
                  >
                    <span aria-hidden className={cn("size-2.5 shrink-0 rounded-[2px] [print-color-adjust:exact]", URGENCY_DOT[u])} />
                    <span>{URGENCY_LABELS[u]}</span>
                    <span className="sr-only">, {n}</span>
                  </button>
                </li>
              );
            })}
            {ungraded > 0 ? (
              <li className="flex min-h-11 items-center gap-1.5 whitespace-nowrap px-2 text-dense text-fg-muted sm:min-h-8">
                <span aria-hidden className="size-2.5 shrink-0 rounded-[2px] border border-line-strong" />
                <span>Not graded</span>
                <span className="font-semibold tabular-nums text-heading">{ungraded}</span>
              </li>
            ) : null}
          </ul>
        </>
      )}
    </Panel>
  );
}
