"use client";

import { CalendarDays, Calculator, Clock3, Grid2X2, ListOrdered, Loader2, Target, TrendingUp, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Quadrant as QuadrantChart } from "@/components/charts";
import { errorMessage, errorStatus, getStudyPlan } from "@/lib/api";
import { clampPct } from "@/lib/format";
import type {
  CalendarActivity,
  PlanAction,
  PlanTopic,
  Quadrant as QuadrantKey,
  Result,
  RoadmapStage,
  StrategyMode,
  StudyPlan,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { Notice, btnSecondary } from "./dialog";
import { fmtHours, fmtISTDate, fmtMarks, fmtNumber, fmtPctValue, fmtRoi, plannedMinutesText, safeNumber } from "./format";
import { QRefChip } from "./immediate-reading";
import { normalizePlan } from "./normalize";
import { MeterBar } from "./primitives";
import { DetailTag as Pill } from "./analytics/shared";
import { DetailDisclosure, DetailItems, DetailPanel } from "./analytics/shared";
import { DetailPanel as FoldSection } from "./analytics/shared";
import { subjectFill } from "./summary/focus-list";
import { LABELS } from "@/components/student/format";

type Order = "observed" | "roi";

const DAY_MIN = 1;
/** The slider reaches at least 150 days, and always the batch's real days to the exam. */
const DAY_MAX_MIN = 150;
const HOURS_MIN = 3;
const HOURS_MAX = 40;
const DEBOUNCE_MS = 200;
const COMPARE_DAYS = [90, 30, 7] as const;

const PRESETS: { days: number; label: string }[] = [
  { days: 120, label: "120 days, broad" },
  { days: 45, label: "45 days, focused" },
  { days: 14, label: "14 days, revision" },
  { days: 5, label: "5 days, consolidation" },
];

const MODE_LOOK: Record<StrategyMode, { label: string; pill: string }> = {
  broad: { label: "Broad coverage", pill: "bg-sunken text-fg" },
  focused: { label: "Focused", pill: "bg-sunken text-fg" },
  revision: { label: "Revision", pill: "bg-sunken text-fg" },
  consolidation: { label: "Consolidation", pill: "bg-sunken text-fg" },
};

const QUADRANTS: { key: QuadrantKey; label: string; desc: string; dot: string; fill: string }[] = [
  {
    key: "priority_focus",
    label: "Fix first",
    desc: "Below 70% and worth many marks",
    dot: "bg-bad-600",
    fill: "fill-bad-600",
  },
  {
    key: "maintain",
    label: "Keep sharp",
    desc: "70% or more and worth many marks",
    dot: "bg-ok-600",
    fill: "fill-ok-600",
  },
  {
    key: "deprioritise",
    label: "Later",
    desc: "Below 70% but worth few marks in the time left",
    dot: "bg-warn-500",
    fill: "fill-warn-500",
  },
  {
    key: "no_action",
    label: "Leave as is",
    desc: "70% or more and worth few marks: a light refresher",
    dot: "bg-line-strong",
    fill: "fill-line-strong",
  },
];

const QUADRANT_BY_KEY = Object.fromEntries(QUADRANTS.map((q) => [q.key, q])) as Record<QuadrantKey, (typeof QUADRANTS)[number]>;

// The same words as the focus list and the calendar.
const ACTION_LABEL: Record<PlanAction, string> = {
  learn: "Learn",
  drill: "Fix errors",
  fix_errors: "Fix errors",
  maintain: "Keep warm",
  none: "—",
};

const ACTIVITY_LOOK: Record<CalendarActivity, { label: string; cls: string }> = {
  learn: { label: "Learn", cls: "" },
  drill: { label: "Fix errors", cls: "" },
  fix_errors: { label: "Fix errors", cls: "" },
  review: { label: "Review", cls: "" },
  checkpoint: { label: "Checkpoint", cls: "" },
};

const clampDays = (n: number, max: number) => Math.min(max, Math.max(DAY_MIN, Math.round(safeNumber(n, 120))));
const clampHours = (n: number) => Math.min(HOURS_MAX, Math.max(HOURS_MIN, Math.round(safeNumber(n, 18))));

/** Top-five rows: observed-gap order (qualitative_rank) or the illustrative ROI ranking. */
function topRows(plan: StudyPlan, result: Result, order: Order): { row: PlanTopic; label: string }[] {
  const qual = new Map(result.roi_recommendations.map((p) => [p.topic, p.qualitative_rank]));
  if (order === "roi") {
    const focus = plan.focus.length
      ? plan.focus
      : [...plan.topics].filter((t) => t.roi > 0).sort((a, b) => b.roi - a.roi);
    return focus.slice(0, 5).map((row, i) => ({ row, label: `#${row.rank ?? i + 1}` }));
  }
  const candidates = plan.topics.filter(
    (t) => (qual.get(t.topic) ?? null) !== null || t.rank !== null || t.mastery < t.target_mastery,
  );
  return candidates
    .sort(
      (a, b) =>
        (qual.get(a.topic) ?? 999) - (qual.get(b.topic) ?? 999) ||
        a.mastery - b.mastery ||
        b.roi - a.roi,
    )
    .slice(0, 5)
    .map((row, i) => {
      const q = qual.get(row.topic);
      return { row, label: q ? `P${q}` : `${i + 1}` };
    });
}

const BLOCK_ICONS: Record<string, LucideIcon> = {
  "Preparation Strategy": Target,
  "Ranked Topics": ListOrdered,
  "Priority Matrix": Grid2X2,
  "Effort Watch": Clock3,
  "Return per Hour": TrendingUp,
  "Calculation Details": Calculator,
  "Weekly Calendar": CalendarDays,
  "Teaching Roadmap": CalendarDays,
  "Compare Time Horizons": Clock3,
};

function Block({ title, children, className, aside }: { title: string; children: ReactNode; className?: string; aside?: ReactNode }) {
  return <DetailPanel title={title} icon={BLOCK_ICONS[title] ?? Target} action={aside} className={cn("print:break-inside-avoid [&>div:first-child_h3]:text-base", className)}>{children}</DetailPanel>;
}

/** Effort flags, then the chapters put off: the first five, the rest behind "Show all". */
function EffortFlags({ plan }: { plan: StudyPlan }) {
  const [all, setAll] = useState(false);
  const items = [
    ...plan.effort_flags.map((f) => ({
      title: `${f.topic}: ${f.kind === "over_investing" ? "over-investing" : "low marginal return"}`,
      text: f.message,
    })),
    ...plan.deprioritised.map((d) => ({ title: `${d.topic}: later`, text: d.reason })),
  ];
  if (items.length === 0) return <p className="text-sm text-fg-muted">No effort flags for these inputs.</p>;
  const shown = all ? items : items.slice(0, FLAGS_SHOWN);
  return (
    <>
      <ul className="space-y-2 text-sm">
        {shown.map((it, i) => (
          <li key={i} className="text-heading">
            <span className="font-medium">{it.title}</span>
            <span className="block text-xs leading-normal text-fg-muted">{it.text}</span>
          </li>
        ))}
      </ul>
      {items.length > FLAGS_SHOWN ? (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          className={cn(btnSecondary, "mt-3")}
        >
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      ) : null}
    </>
  );
}

const FLAGS_SHOWN = 5;

function StrategyCard({ plan, result, touched, days }: { plan: StudyPlan; result: Result; touched: boolean; days: number }) {
  const batch = result.report_meta.batch;
  const look = MODE_LOOK[plan.strategy_mode];
  const ps = plan.projected_score;
  const scale = ps.scale_max > 0 ? ps.scale_max : 100;
  return (
    <Block title="Preparation Strategy">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Pill className={look.pill}>{look.label} mode</Pill>
            {plan.days_to_exam !== null ? (
              <span className="text-xs tabular-nums text-fg-muted">{plan.days_to_exam} days to {plan.exam}</span>
            ) : null}
          </div>
          <p className="mt-2 text-base font-semibold text-heading">{(plan.strategy_title || look.label).replace(/ \u00b7 /g, ", ")}</p>
          {plan.strategy_text ? <DetailDisclosure className="mt-2" summary="Strategy Details"><p>{plan.strategy_text}</p></DetailDisclosure> : null}
          <p className="mt-2 text-xs text-fg-muted">
            {batch.exam_date
              ? `Exam date ${fmtISTDate(batch.exam_date)}${
                  batch.exam_date_assumed ? " is an assumed default, not a date set for this batch" : " (set for this batch)"
                }.`
              : "No exam date is set for this batch."}
            {touched ? ` What-if: ${days} days; the batch's actual figure is ${batch.days_to_exam ?? "unknown"} days.` : ""}
          </p>
        </div>
        <div className="self-start rounded-control border border-border bg-kpi p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="text-fg-muted">Projected score (estimate)</span>
            <span className="text-figure font-bold tabular-nums text-heading">
              {fmtPctValue(ps.current)} to {fmtPctValue(ps.expected)}
            </span>
          </div>
          <p className="text-right text-xs tabular-nums text-fg-muted">
            range {fmtPctValue(ps.low)}–{fmtPctValue(ps.high)}
          </p>
          <div className="relative mt-2 h-2 w-full rounded-tag bg-sunken [print-color-adjust:exact]" aria-hidden>
            <div className="absolute inset-y-0 left-0 rounded-tag bg-series-1" style={{ width: `${clampPct((ps.current / scale) * 100)}%` }} />
            <div
              className="absolute inset-y-0 rounded-tag bg-seq-2"
              style={{
                left: `${clampPct((ps.low / scale) * 100)}%`,
                width: `${Math.max(0.8, clampPct((ps.high / scale) * 100) - clampPct((ps.low / scale) * 100))}%`,
              }}
            />
          </div>
          <p className="mt-1.5 text-xs text-fg-muted">
            <span className="mr-1 inline-block h-2 w-3 rounded-tag bg-series-1 align-middle" aria-hidden /> current
            <span className="ml-2 mr-1 inline-block h-2 w-3 rounded-tag bg-seq-2 align-middle" aria-hidden /> range,{" "}
            {(ps.label || "An estimate, not a forecast").replace(/ \u00b7 /g, ", ")}
          </p>
        </div>
      </div>
    </Block>
  );
}

function TopFiveTable({ plan, result, order, showRoi }: { plan: StudyPlan; result: Result; order: Order; showRoi: boolean }) {
  const rows = topRows(plan, result, order);
  if (rows.length === 0) {
    return <p className="text-sm text-fg-muted">No topic with a recoverable gap.</p>;
  }
  return (
    <div className="relative overflow-x-auto print:overflow-visible">
      <table className={cn("w-full border-collapse text-sm print:min-w-0", showRoi ? "min-w-[52rem]" : "min-w-[36rem]")}>
        <caption className="sr-only">Next five topics</caption>
        <thead className="bg-table-head text-table-head-foreground [&_th]:px-2.5 [&_th]:font-bold bg-table-head text-table-head-foreground [&_th]:px-2.5 [&_th]:font-bold [&_tr]:text-table-head-foreground">
          <tr className="border-b border-line-strong text-left text-xs text-fg-muted">
            <th scope="col" className="px-2 py-2 font-medium">{order === "roi" ? "Rank" : "Order"}</th>
            <th scope="col" className="px-2 py-2 font-medium">Topic</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Mastery</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Exam marks</th>
            {showRoi ? <th scope="col" className="px-2 py-2 text-right font-medium">Base h</th> : null}
            {showRoi ? <th scope="col" className="px-2 py-2 text-right font-medium">Allocated h</th> : null}
            {showRoi ? <th scope="col" className="px-2 py-2 text-right font-medium">ROI</th> : null}
            <th scope="col" className="px-2 py-2 font-medium">Action</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Now and target</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">+marks (range)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, label }) => (
            <tr key={row.topic} className="border-b border-line-soft hover:bg-canvas">
              <td className="px-2 py-2 tabular-nums text-fg-muted">{label}</td>
              <th scope="row" className="px-2 py-2 text-left font-normal">
                <span className="inline-flex items-center gap-2 font-semibold text-heading"><span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", subjectFill(row.subject))} />{row.topic}</span>
                <span className="block text-xs text-fg-muted">
                  {row.subject}
                  {row.chapter && row.chapter !== row.topic ? `, ${row.chapter}` : ""}
                </span>
              </th>
              <td className="px-2 py-2 text-right tabular-nums">{fmtPctValue(row.mastery)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{fmtMarks(row.exam_marks)}</td>
              {showRoi ? <td className="px-2 py-2 text-right tabular-nums">{fmtHours(row.effort_hours)}</td> : null}
              {showRoi ? (
                <td className="px-2 py-2 text-right font-medium tabular-nums text-heading">{fmtHours(row.allocated_hours)}</td>
              ) : null}
              {showRoi ? <td className="px-2 py-2 text-right tabular-nums">{fmtRoi(row.roi)}</td> : null}
              <td className="px-2 py-2 text-fg"><Pill tone={row.action === "maintain" ? "ok" : row.action === "none" ? "neutral" : "info"} title={QUADRANT_BY_KEY[row.quadrant]?.desc}>{ACTION_LABEL[row.action] ?? row.action}</Pill></td>
              <td className="px-2 py-2 text-right tabular-nums">
                {fmtPctValue(row.mastery)} to {fmtPctValue(row.target_mastery)}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                +{fmtMarks(row.gain_marks)}{" "}
                <span className="text-xs tabular-nums text-fg-muted">
                  ({fmtMarks(row.gain_low)}–{fmtMarks(row.gain_high)})
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


function QuadrantScatter({ topics, showRoi }: { topics: PlanTopic[]; showRoi: boolean }) {
  // With placeholder effort hours (1 h each) ROI per hour is just the gain: plot and name the gain instead.
  const yOf = (t: PlanTopic) => (showRoi ? t.roi : t.gain_marks);
  const top = topics.reduce((m, t) => Math.max(m, yOf(t)), 0);
  const yMax = top > 0 ? Math.ceil(top * 1.15) : 1;
  return (
    <QuadrantChart
      points={numbered(topics).map(({ t, n }) => ({
        label: t.topic,
        x: clampPct(t.mastery),
        y: Math.max(0, yOf(t)),
        subject: t.subject,
        tag: n,
      }))}
      xLabel="Mastery now"
      yLabel={showRoi ? "Return per study hour" : "Marks to gain"}
      xUnit="%"
      yUnit=""
      xDomain={[0, 100]}
      yDomain={[0, yMax]}
      xSplit={70}
      ySplit={top > 0 ? top / 2 : yMax / 2}
      corners={{ topLeft: "Fix first", topRight: "Keep sharp", bottomLeft: "Later", bottomRight: "Leave as is" }}
      table={true}
    />
  );
}

/** Topics numbered by ROI (highest first): the scatter markers and their legend share these numbers. */
function numbered(topics: PlanTopic[]): { t: PlanTopic; n: number }[] {
  return [...topics]
    .sort((a, b) => b.roi - a.roi || a.mastery - b.mastery || a.topic.localeCompare(b.topic))
    .map((t, i) => ({ t, n: i + 1 }));
}

function ScatterLegend({ topics, showRoi }: { topics: PlanTopic[]; showRoi: boolean }) {
  return (
    <ol className="mt-2 grid gap-x-3 gap-y-0.5 text-xs tabular-nums text-fg-muted sm:grid-cols-2">
      <DetailItems>{numbered(topics).map(({ t, n }) => (
        <li key={t.topic} className="flex min-w-0 items-center gap-1.5">
          {/* Dark number on white inside a ring of the subject colour: white text on the Chemistry and
              Biology fills would fall below 4.5:1. */}
          <span
            aria-hidden
            className="grid size-5 shrink-0 place-items-center rounded-full border-2 bg-surface text-xs font-semibold text-heading [print-color-adjust:exact]"
            style={{ borderColor: `var(--color-${subjectFill(t.subject).replace(/^bg-/, "")})` }}
          >
            {n}
          </span>
          <span className="truncate" title={t.quadrant_reason || t.topic}>
            {t.topic}, {fmtPctValue(t.mastery)}, {showRoi ? `return ${fmtRoi(t.roi)}` : `+${fmtMarks(t.gain_marks)} marks`}
          </span>
        </li>
      ))}
    </DetailItems></ol>
  );
}

function RoiBars({ topics }: { topics: PlanTopic[] }) {
  const sorted = [...topics].sort((a, b) => b.roi - a.roi);
  const top = sorted[0]?.roi ?? 0;
  return (
    <ul className="space-y-2">
      <DetailItems>{sorted.map((t) => (
        <li key={t.topic} className="grid grid-cols-[minmax(0,9rem)_1fr_3rem] items-center gap-2 text-xs sm:grid-cols-[minmax(0,13rem)_1fr_3rem]">
          <span className="truncate text-fg" title={t.topic}>
            {t.topic}
          </span>
          <MeterBar
            size="sm"
            percent={top > 0 ? (t.roi / top) * 100 : 0}
            label={`${t.topic} ROI relative to the top topic`}
            valueText={`ROI ${fmtRoi(t.roi)}`}
            fillClass={subjectFill(t.subject)}
            trackClass="bg-line-soft"
          />
          <span className="text-right tabular-nums text-fg-muted">{fmtRoi(t.roi)}</span>
        </li>
      ))}
    </DetailItems></ul>
  );
}

/**
 * The engine's formula and arithmetic for #1. With placeholder effort hours (1 h each) the "÷ effort
 * hours" step changes nothing, so it is dropped and the figure is named the expected gain.
 */
function gainOnly(text: string): string {
  return text
    .replace(/\bROI\b/g, "Expected gain")
    .replace(/\s*[/÷]\s*effort hours/gi, "")
    .replace(/\s*[/÷]\s*1(?:\.0+)?\s*h\b/g, "");
}

function Explain({ plan, showRoi }: { plan: StudyPlan; showRoi: boolean }) {
  const ex = plan.explanation;
  const formula = ex ? (showRoi ? ex.formula : gainOnly(ex.formula)) : "";
  const arithmetic = ex ? (showRoi ? ex.arithmetic : gainOnly(ex.arithmetic)) : "";
  return (
    <div className="space-y-3">
      {ex ? (
        <>
          <p className="text-sm text-fg">
            <span className="font-semibold text-heading">#1 {ex.topic}.</span> {formula}
          </p>
          <pre className="whitespace-pre-wrap break-words rounded-control border border-line bg-canvas px-3 py-2 font-mono text-xs leading-relaxed text-heading">
            {arithmetic}
          </pre>
          <dl className="grid grid-cols-3 divide-x divide-line-soft border-y border-line text-xs sm:grid-cols-6">
            {[
              ["Exam marks", fmtMarks(ex.inputs.exam_marks)],
              ["Mastery", fmtPctValue(ex.inputs.mastery)],
              ["Target", `${fmtNumber(ex.inputs.target_mastery)}%`],
              ["Time factor", fmtNumber(ex.inputs.time_factor, 3)],
              ...(showRoi
                ? [
                    ["Effort", fmtHours(ex.inputs.effort_hours)],
                    ["ROI", fmtRoi(ex.inputs.roi)],
                  ]
                : []),
            ].map(([k, v]) => (
              <div key={k} className="px-2 py-1.5">
                <dt className="text-fg-muted">{k}</dt>
                <dd className="font-semibold tabular-nums text-heading">{v}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="text-sm text-fg-muted">No ranked topic to explain for these inputs.</p>
      )}
      {showRoi ? null : (
        <p className="text-xs leading-relaxed text-fg-muted">
          Effort hours for these topics are a placeholder (1 h each), so no per-hour figure is shown: the order follows the
          marks each topic can still add.
        </p>
      )}
    </div>
  );
}

/** "Fri, 27 Nov" (the report's date format, without the year inside one week). */
function dayLabel(date: string | null): string {
  if (!date) return "";
  const t = Date.parse(`${date}T12:00:00+05:30`);
  return Number.isNaN(t)
    ? ""
    : new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })
        .format(t)
        .replace(/^(\w+)\s/, "$1, ");
}

/** The week's study blocks; `notes` (the student's plan) prints each block's note under it. */
export function WeeklyCalendar({ plan, notes = false }: { plan: StudyPlan; notes?: boolean }) {
  const days = plan.weekly_calendar.slice(0, 7);
  if (days.length === 0) return <p className="text-sm text-fg-muted">No calendar for these inputs.</p>;
  const plannedMinutes = safeNumber(plan.planned_minutes_total);
  // Same window as the engine: the weekly budget, pro-rated when the exam is under 7 days away.
  const daysLeft = plan.days_to_exam;
  const windowHours =
    daysLeft !== null && daysLeft >= 0 && daysLeft < 7
      ? (safeNumber(plan.study_hours) * Math.max(1, daysLeft)) / 7
      : safeNumber(plan.study_hours);
  const unplacedHours = Math.floor(Math.max(0, windowHours * 60 - plannedMinutes) / 30) / 2;
  return (
    <>
    {unplacedHours > 0 ? (
      <p className="mb-2 text-xs text-fg-muted">
        {notes
          ? `These blocks take ${plannedMinutesText(plannedMinutes)} of your ${fmtNumber(windowHours)} h a week; spend the rest on timed mixed practice.`
          : `The blocks below total ${plannedMinutesText(plannedMinutes)} of the ${fmtNumber(windowHours)} h weekly budget (at most 2 topics a day, heavy topics on alternate days); spend the rest on mixed timed practice across all topics.`}
      </p>
    ) : null}
    <ol className={cn("grid grid-cols-1 gap-2", notes ? "sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4" : "md:grid-cols-7 print:grid-cols-7")}>
      {days.map((d) => {
        const minutes = d.blocks.reduce((m, b) => m + safeNumber(b.minutes), 0);
        return (
          <li key={d.day} className="min-w-0 border-t-2 border-line pt-2 print:break-inside-avoid">
            <p className="flex items-baseline justify-between gap-1 text-xs">
              <span className="font-semibold tabular-nums text-heading">{dayLabel(d.date) || `Day ${d.day}`}</span>
              <span className="tabular-nums text-fg-muted">{minutes} min</span>
            </p>
            {d.blocks.length ? (
              <ul className="mt-1.5 space-y-1">
                {d.blocks.map((b, i) => {
                  const look = ACTIVITY_LOOK[b.activity] ?? ACTIVITY_LOOK.review;
                  return (
                    <li key={i} className={cn("border-t border-line-soft pt-1 text-xs leading-snug first:border-t-0 first:pt-0", look.cls)} title={notes ? undefined : b.note}>
                      <span className="font-medium text-heading">{look.label}</span>, <span className="tabular-nums">{b.minutes} min</span>
                      <span className={cn("block text-fg-muted", !notes && "truncate")}>{b.topic}</span>
                      {notes && b.note ? <span className="mt-0.5 block text-fg">{b.note}</span> : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-1.5 text-xs text-fg-muted">Rest / mixed revision</p>
            )}
          </li>
        );
      })}
    </ol>
    </>
  );
}

const STAGE_SPAN: Record<RoadmapStage["horizon"], [number, number]> = {
  "7": [0, 7],
  "30": [7, 30],
  "60": [30, 60],
  "90": [60, 90],
};

/** 7/30/60/90-day roadmap: CSS Gantt on a 0-90 day axis plus one card per stage. */
function Roadmap({ plan, days }: { plan: StudyPlan; days: number | null }) {
  const stages = plan.roadmap;
  if (stages.length === 0) return <p className="text-sm text-fg-muted">No roadmap for these inputs.</p>;
  const examAt = days !== null && days >= 0 && days <= 90 ? (days / 90) * 100 : null;
  return (
    <div>
      <div className="rounded-panel border border-line bg-surface p-3">
        <div className="space-y-2">
          {stages.map((s) => {
            const [a, b] = STAGE_SPAN[s.horizon] ?? [0, 7];
            return (
              <div key={s.horizon} className="grid grid-cols-[4.5rem_1fr] items-center gap-2 text-xs">
                <span className={cn("font-medium", s.applicable ? "text-heading" : "text-fg-muted")}>{s.days_label}</span>
                <div className="relative h-5 rounded-tag bg-sunken [print-color-adjust:exact]">
                  <div
                    className={cn(
                      "absolute inset-y-0 rounded-tag px-1.5 text-xs font-medium leading-5 tabular-nums",
                      s.applicable ? "bg-accent-700 text-white" : "bg-line text-fg",
                    )}
                    style={{ left: `${(a / 90) * 100}%`, width: `${((b - a) / 90) * 100}%` }}
                    title={s.title}
                  >
                    <span className="block truncate">{s.horizon}d</span>
                  </div>
                  {examAt !== null ? (
                    <span aria-hidden className="absolute -inset-y-1 w-0.5 bg-bad-600" style={{ left: `${examAt}%` }} />
                  ) : null}
                </div>
              </div>
            );
          })}
          <div className="grid grid-cols-[4.5rem_1fr] gap-2 text-xs tabular-nums text-fg-muted" aria-hidden>
            <span>Day</span>
            <div className="relative h-4">
              {[0, 7, 30, 60, 90].map((t) => (
                <span key={t} className={cn("absolute", t === 0 ? "" : t === 90 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${(t / 90) * 100}%` }}>
                  {t}
                </span>
              ))}
            </div>
          </div>
        </div>
        {examAt !== null ? (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-bad-600">
            <span aria-hidden className="inline-block h-3 w-0.5 bg-bad-600" /> Exam in {days} days: later stages are greyed out.
          </p>
        ) : null}
      </div>
      <ol className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stages.map((s) => (
          <li
            key={s.horizon}
            className={cn(
              "rounded-control border border-line p-3 text-sm print:break-inside-avoid",
              s.applicable ? "bg-surface" : "bg-canvas text-fg-muted",
            )}
          >
            <p className="text-xs tabular-nums text-fg-muted">
              {s.horizon}-day, {s.days_label}
            </p>
            <p className={cn("mt-0.5 font-semibold", s.applicable ? "text-heading" : "text-fg-muted")}>{s.title}</p>
            <ul className={cn("mt-1.5 list-disc space-y-0.5 pl-4 text-xs", s.applicable ? "text-fg" : "text-fg-muted")}>
              {s.tasks.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
            {s.checkpoint ? <p className="mt-2 text-xs"><span className="font-medium">Checkpoint:</span> {s.checkpoint}</p> : null}
            <p className="mt-1 text-xs text-fg-muted">{s.applicable ? s.condition : `Not applicable: ${s.condition}`}</p>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-fg-muted">Sequential milestones, not an exam countdown; not a score prediction.</p>
    </div>
  );
}

type CompareState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; hours: number; plans: StudyPlan[] }
  | { kind: "error"; message: string };

function Compare({ state, onRun, hours }: { state: CompareState; onRun: () => void; hours: number }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnSecondary} onClick={onRun} disabled={state.kind === "loading"}>
          {state.kind === "loading" ? <Loader2 className="size-4 animate-spin" aria-hidden strokeWidth={1.75} /> : null}
          {state.kind === "ready" ? "Refresh comparison" : "Compare 90 / 30 / 7 days"}
        </button>
        <span className="text-xs text-fg-muted">Three plans for the same marks at {hours} h/week, fetched in parallel.</span>
      </div>
      {state.kind === "error" ? <Notice tone="warn" className="mt-3">{state.message}</Notice> : null}
      {state.kind === "ready" ? (
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {state.plans.map((p, i) => (
            <div key={COMPARE_DAYS[i]} className="rounded-control border border-line p-3 print:break-inside-avoid">
              <p className="text-base font-semibold tabular-nums text-heading">{COMPARE_DAYS[i]} days</p>
              <Pill className={cn("mt-1", MODE_LOOK[p.strategy_mode].pill)}>{MODE_LOOK[p.strategy_mode].label}</Pill>
              <ol className="mt-2 space-y-1 text-xs text-fg">
                {p.focus.slice(0, 3).map((t, j) => (
                  <li key={t.topic} className="flex justify-between gap-2">
                    <span className="truncate">
                      {j + 1}. {t.topic}
                    </span>
                    <span className="shrink-0 tabular-nums text-fg-muted">
                      {ACTION_LABEL[t.action]}, {fmtHours(t.allocated_hours)}
                    </span>
                  </li>
                ))}
                {p.focus.length === 0 ? <li className="text-fg-muted">No focus topics</li> : null}
              </ol>
              <p className="mt-2 text-xs tabular-nums text-fg-muted">
                Estimate {fmtNumber(p.projected_score.current)} to {fmtNumber(p.projected_score.expected)} (
                {fmtNumber(p.projected_score.low)}-{fmtNumber(p.projected_score.high)})
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Preparation ROI Lab (FR-4.3/4.5/4.6/4.7/4.12): an illustrative, deterministic what-if over the
 * study plan. Moving the sliders re-requests GET /api/results/{id}/plan (debounced); the stored plan
 * is the initial data. Nothing here is a calibrated NEET forecast.
 */
export function RoiLab({ result }: { result: Result }) {
  const id = result.submission.id;
  const initial = result.study_plan;
  const batch = result.report_meta.batch;
  const pct = result.percentage;
  const dayMax = Math.max(DAY_MAX_MIN, initial.days_to_exam ?? 0, batch.days_to_exam ?? 0);
  const [days, setDays] = useState(() => clampDays(initial.days_to_exam ?? batch.days_to_exam ?? 120, dayMax));
  const [hours, setHours] = useState(() => clampHours(initial.study_hours || 18));
  const [touched, setTouched] = useState(false);
  const [plans, setPlans] = useState<Record<string, StudyPlan>>({});
  const [last, setLast] = useState<StudyPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<Order>("observed");
  const [compare, setCompare] = useState<CompareState>({ kind: "idle" });
  const key = `${days}|${hours}`;
  const cached = plans[key];

  useEffect(() => {
    if (!touched || cached) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const raw = await getStudyPlan(id, { daysToExam: days, studyHours: hours });
        if (cancelled) return;
        const plan = normalizePlan(raw, batch, pct);
        setPlans((prev) => ({ ...prev, [key]: plan }));
        setLast(plan);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          errorStatus(err) === 404
            ? "The what-if endpoint (GET /api/results/{id}/plan) is not available on this backend yet; showing the stored plan."
            : `What-if unavailable: ${errorMessage(err)} Showing the last plan.`,
        );
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [touched, cached, id, days, hours, key, batch, pct]);

  const plan = !touched ? initial : (cached ?? last ?? initial);
  const pending = touched && !cached && !error;
  const topics = plan.topics;
  const basis = result.roi_basis;
  const showRoi = basis.effort_source_kind !== "placeholder";
  const shownOrder: Order = showRoi ? order : "observed";

  const moveDays = (n: number) => {
    setTouched(true);
    setDays(clampDays(n, dayMax));
  };
  const moveHours = (n: number) => {
    setTouched(true);
    setHours(clampHours(n));
  };

  async function runCompare() {
    setCompare({ kind: "loading" });
    try {
      const raws = await Promise.all(COMPARE_DAYS.map((d) => getStudyPlan(id, { daysToExam: d, studyHours: hours })));
      setCompare({ kind: "ready", hours, plans: raws.map((r) => normalizePlan(r, batch, pct)) });
    } catch (err) {
      setCompare({
        kind: "error",
        message:
          errorStatus(err) === 404
            ? "Comparison needs GET /api/results/{id}/plan, which this backend does not serve yet."
            : errorMessage(err),
      });
    }
  }

  return (
    <FoldSection
      id="roi-lab"
      title={LABELS.priorities}
      description="Explore topic priorities · Adjust days and weekly hours"
      action={<Pill tone="info">Illustrative</Pill>}
    >
      <div className="space-y-4">
        <Notice tone="info">Illustrative planning estimates · No calibrated score forecast</Notice>
          <DetailDisclosure summary="Planning Basis & Formula">
          <p className="font-medium text-heading">A planning aid, not a NEET forecast</p>
          <p className="mt-1 text-xs leading-normal text-fg-muted">
            There is no calibrated data on how study time turns into marks yet. Chapter weights and effort hours
            are estimates, not taken from licensed past papers.{" "}
            {result.question_evaluations.some((q) => q.question_type === "mcq")
              ? "MCQ negative marking is already netted into the observed mastery (floored at 0%)."
              : "No negative marking in this rubric."}
          </p>
          <div className="mt-2 space-y-1 font-mono text-xs leading-relaxed text-fg-muted">
            <p>Expected gain = exam marks × (target − mastery) / 100 × time factor</p>
            {showRoi ? <p>Return per hour = expected gain ÷ effort hours</p> : null}
          </div>
        </DetailDisclosure>
        <div className="grid gap-x-8 gap-y-4 border-y border-line-soft py-4 md:grid-cols-2 print:hidden">
          <div>
            <label htmlFor="roi-days" className="flex items-baseline justify-between text-sm font-medium text-fg">
              Days to exam
              <span className="text-base font-semibold tabular-nums text-heading">{days}</span>
            </label>
            <input
              id="roi-days"
              type="range"
              min={DAY_MIN}
              max={dayMax}
              value={days}
              onChange={(e) => moveDays(Number(e.target.value))}
              className="mt-2 min-h-11 w-full accent-accent-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  aria-pressed={days === p.days}
                  onClick={() => moveDays(p.days)}
                  className={cn(
                    "min-h-11 sm:min-h-8 cursor-pointer rounded-tag border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                    days === p.days ? "border-accent-600 bg-accent-50 text-accent-800" : "border-line-strong bg-surface text-fg hover:bg-canvas",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="roi-hours" className="flex items-baseline justify-between text-sm font-medium text-fg">
              Study budget (hours / week)
              <span className="text-base font-semibold tabular-nums text-heading">{hours}</span>
            </label>
            <input
              id="roi-hours"
              type="range"
              min={HOURS_MIN}
              max={HOURS_MAX}
              value={hours}
              onChange={(e) => moveHours(Number(e.target.value))}
              className="mt-2 min-h-11 w-full accent-accent-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            />
            <p className="mt-2 flex items-center gap-1.5 text-xs text-fg-muted" aria-live="polite">
              {pending ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden strokeWidth={1.75} /> Recalculating…
                </>
              ) : touched ? (
                `Plan for ${plan.days_to_exam ?? days} days at ${fmtNumber(plan.study_hours)} h/week`
              ) : (
                `Stored plan for ${plan.days_to_exam ?? days} days at ${fmtNumber(plan.study_hours)} h/week`
              )}
            </p>
          </div>
        </div>
        {error ? <Notice tone="warn">{error}</Notice> : null}

        <div className={cn("space-y-4 transition-opacity duration-150", pending && "opacity-60")}>
          <StrategyCard plan={plan} result={result} touched={touched} days={days} />
          {topics.length === 0 ? (
            <Notice tone="info">No topic rows in this plan (the study-plan engine returned none for this record).</Notice>
          ) : (
            <div className="grid gap-3 min-[701px]:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] print:grid-cols-2">
              <Block title="Priority Matrix">
                <div className="mx-auto w-full max-w-[800px] [&_svg]:min-h-[290px]"><QuadrantScatter topics={topics} showRoi={showRoi} /></div>
                <ScatterLegend topics={topics} showRoi={showRoi} />
              </Block>
              <div className="space-y-4">
                <Block title="Effort Watch">
                  <EffortFlags plan={plan} />
                </Block>
                {showRoi ? (
                  <Block title="Return per Hour">
                    <RoiBars topics={topics} />
                  </Block>
                ) : null}
              </div>
            </div>
          )}


          <div>
            <Block
              title="Ranked Topics"
              aside={
                showRoi ? (
                <div role="group" aria-label="Order" className="flex rounded-control border border-line-strong text-xs print:hidden">
                  {(
                    [
                      ["observed", "By marks lost"],
                      ["roi", "By return per hour"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={order === k}
                      onClick={() => setOrder(k)}
                      className={cn(
"min-h-11 sm:min-h-8 cursor-pointer px-2.5 py-1 font-medium transition-colors duration-150 first:rounded-l-control last:rounded-r-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                        order === k ? "bg-accent-50 text-accent-800" : "bg-surface text-fg-muted hover:bg-canvas",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                ) : null
              }
            >
              <TopFiveTable plan={plan} result={result} order={shownOrder} showRoi={showRoi} />
              {plan.allocation_note ? (
                <p className="mt-2 text-xs text-fg-muted">
                  <span className="font-medium text-heading">Allocation:</span> {plan.allocation_note.replace(/ \u00b7 /g, ", ")}
                </p>
              ) : null}
              <p className="mt-1 text-xs text-fg-muted">
                {shownOrder === "observed"
                  ? "Ordered by the marks lost on this paper (P1 = most marks lost)."
                  : "Ordered by the estimated return per study hour."}
              </p>
            </Block>
          </div>

          <Block title="Calculation Details">
            <DetailDisclosure summary={plan.explanation ? `#1 ${plan.explanation.topic} · View formula and evidence` : "View calculation details"}>
            <Explain plan={plan} showRoi={showRoi} />
            {plan.focus[0]?.question_refs.length ? (
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
                Evidence:
                {plan.focus[0].question_refs.map((q) => (
                  <QRefChip key={q} q={q} />
                ))}
              </p>
            ) : null}
            </DetailDisclosure>
          </Block>
          <Block
            title="Weekly Calendar"
            aside={<span className="text-xs tabular-nums text-fg-muted">{plannedMinutesText(safeNumber(plan.planned_minutes_total))} planned</span>}
          >
          <WeeklyCalendar plan={plan} notes />
          </Block>

          <Block title="Teaching Roadmap">
            <Roadmap plan={plan} days={plan.days_to_exam} />
          </Block>

          <Block title="Compare Time Horizons" className="print:hidden">
            <Compare state={compare} onRun={runCompare} hours={hours} />
          </Block>
        </div>
      </div>
    </FoldSection>
  );
}
