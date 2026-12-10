"use client";

import { Award, CircleCheck, CircleMinus, Flag, PenLine, TrendingUp } from "lucide-react";
import { Bullet, ChartFrame } from "@/components/charts";
import { KpiBand, type KpiItem } from "@/components/ui";
import type { HistoryEntry, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtISTDate, fmtMarks, fmtNumber, fmtPct1, fmtPctValue } from "../format";
import { realMinus } from "../patterns/shared";
import { keyIsDraft, useRubric } from "../use-rubric";
import { isPartialCounts } from "@/lib/attempt-scope";
import { LABELS, comparable } from "@/components/student/format";
import type { ExamMeta } from "@/lib/types";
import { useReportView } from "../report-view-mode";
import { BandChip, bandTone } from "./band-chip";
import { numeric } from "./tokens";

/** "70%" for a rule's whole-number cut point, else the 1-decimal format. */
const rulePct = (p: number) => (Number.isInteger(p) ? `${p}%` : fmtPctValue(p));

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "+4/−1" from the marking rule ("+4 / -1: MCQs +4 correct, ..."), or null. */
function markingScheme(result: Result): string | null {
  const head = (result.scoring_controls?.marking_rule ?? "").split(":")[0]?.trim() ?? "";
  return /^[+−-]?\d/.test(head) ? realMinus(head.replace(/\s*\/\s*/g, "/")) : null;
}

/** Marking scheme and key provenance, without repeating the test title. */
function basisLine(result: Result, meta?: ExamMeta | null): string {
  const n = result.question_evaluations.length || result.outcome_counts.total_questions;
  const scheme = markingScheme(result);
  const draft = keyIsDraft(result.rubric);
  const language = meta?.language === "en" ? "English" : meta?.language;
  const paper = meta?.exam ? `${meta.exam}${meta.year ? ` ${meta.year}` : ""}${language ? `, ${language}` : ""}. ` : "";
  return paper + (
    `${plural(n, "question", "questions")}${scheme ? ` marked ${scheme}` : ""} against ` +
    `${result.rubric.source === "saved_test" ? "a verified bank key" : `the answer key${draft ? ", drafted from the paper" : ""}`}.`
  );
}

/** Marks lost to negative marking (sum of the per-question penalties). */
export function penaltyOf(result: Result): number {
  return result.question_evaluations.reduce((s, q) => s + Math.max(0, q.penalty || 0), 0);
}

/**
 * The Executive Summary band at the top of the report: an introduction with the date, then
 * KPI cards with icons: the score out of the paper's total (with its band as a pill and the
 * percentage), the marks to the target, how many questions were answered, how often an answer was
 * right, what negative marking cost and, when the planner has one, the projected score (labelled
 * Illustrative). One basis line says where the numbers come from. Each figure links to the panel
 * that explains it.
 */
export function ScoreBand({ result, className }: { result: Result; className?: string }) {
  const rubric = useRubric(result.rubric.id);
  const { area, mode } = useReportView();
  const score = result.total_score;
  const total = result.total_marks;
  const band = result.score_band;
  const qs = result.question_evaluations;
  const oc = result.outcome_counts;
  const mcq = qs.some((q) => q.question_type === "mcq");
  const pct = fmtPct1(score, total);
  const partial = isPartialCounts(oc);

  const lead: KpiItem = {
    label: mode === "student" ? LABELS.score : "Observed score",
    icon: Award,
    value: fmtMarks(score),
    unit: `/${fmtMarks(total)}`,
    caption: !partial && band ? (
      <span className="inline-flex flex-wrap items-center justify-center gap-1">
        <BandChip band={band.key} label={band.label} />
        <span className="whitespace-nowrap tabular-nums">{pct}</span>
      </span>
    ) : (
      pct
    ),
    captionTone: partial ? "warn" : band ? bandTone(band.key) : "neutral",
  };

  const items: KpiItem[] = [];
  if (band) {
    const toWhat = band.target_source === "batch_target" ? "Batch target" : "On track";
    const n = band.right_answers_to_target;
    items.push(
      band.marks_to_target > 0
        ? {
            label: "Marks to target",
            icon: Flag,
            value: fmtMarks(band.marks_to_target),
            caption: (
              <>
                <span className="whitespace-nowrap tabular-nums">Target {fmtMarks(band.target_marks)}</span>
                {mcq && n > 0 ? (
                  <> · <span className="whitespace-nowrap tabular-nums">≈{n} right answers</span></>
                ) : null}
              </>
            ),
            href: "#focus",
          }
        : {
            label: `Above ${toWhat.replace(/ /g, "\u00a0")}`,
            icon: Flag,
            value: `+${fmtMarks(score - band.target_marks)}`,
            unit: "marks",
            captionTone: "ok",
            caption: <>Keep it there · <span className="whitespace-nowrap tabular-nums">target {fmtMarks(band.target_marks)}</span></>,
            href: "#focus",
          },
    );
  }
  const scorable = (oc.total_questions || qs.length) - (oc.bonus ?? 0);
  const attempted = oc.attempted ?? scorable - oc.blank;
  if (scorable > 0) {
    const left = Math.max(0, scorable - attempted);
    items.push({
      label: "Answered",
      icon: PenLine,
      value: String(attempted),
      unit: `/${scorable}`,
      caption: left > 0 ? `${left} left blank` : "None left blank",
      href: "#why-lost",
    });
  }
  if (mcq && attempted > 0) {
    const right = oc.right ?? oc.full;
    items.push({
      label: "Right when answered",
      icon: CircleCheck,
      value: String(Math.round((right / attempted) * 100)),
      unit: "%",
      caption: `${right} of ${attempted} right`,
      href: "#subjects",
    });
  }
  const penalty = penaltyOf(result);
  if (mcq && penalty > 0) {
    const wrong = oc.wrong ?? oc.zero;
    items.push({
      label: "Negative marking",
      icon: CircleMinus,
      value: fmtMarks(-penalty),
      caption: penalty === wrong ? `${wrong} wrong × −1` : plural(wrong, "wrong answer", "wrong answers"),
      captionTone: "bad",
      href: "#why-lost",
    });
  }
  const ps = result.study_plan.projected_score;
  if (area !== "student" && !partial && ps.scale_max > 0 && ps.expected > ps.current + 0.05) {
    const percent = ps.scale_max === 100;
    items.push({
      label: "Illustrative projection",
      icon: TrendingUp,
      value: fmtNumber(ps.expected),
      unit: percent ? "%" : `/${fmtNumber(ps.scale_max)}`,
      caption: `Range ${fmtNumber(ps.low)}–${fmtNumber(ps.high)}${percent ? "%" : ""}`,
    });
  }

  const when = fmtISTDate(result.report_meta.executed_at || result.submission.updated_at);
  return (
    <KpiBand
      label="Score summary"
      intro={{
        title: "Executive Summary",
        description: `Graded ${when}`,
        note: area === "student" ? "Your score, target and next steps at a glance" : "Score, target and next steps at a glance",
      }}
      lead={lead}
      items={items}
      basis={basisLine(result, rubric?.content.exam_meta)}
      className={cn("[&_h2]:max-w-[20ch] [&_h2]:text-balance [&_dd>span>span:nth-child(2)]:whitespace-nowrap", className)}
    />
  );
}

/** Score trend with an end dot and value (three or more tests; two are named in a sentence). */
function Trend({ history, currentId, result }: { history: HistoryEntry[]; currentId: number; result: Result }) {
  if (isPartialCounts(result.outcome_counts)) return <p className="text-dense text-fg-muted">Take a full test to compare progress.</p>;
  const current = history.find((h) => h.submission_id === currentId) ?? {
    total_marks: result.total_marks, subjects: result.subject_rollup.map((s) => s.subject),
  } as HistoryEntry;
  const tests = history.filter((h) => (h.input_kind ?? "document") !== "voice" && comparable(h, current)
    && (!h.outcome_counts || !isPartialCounts(h.outcome_counts)))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).slice(-5);
  if (tests.length < 2) return null;
  const pctOf = (h: HistoryEntry) => (h.total_marks > 0 ? (h.score / h.total_marks) * 100 : h.pct);
  if (tests.length === 2) {
    const prev = tests.find((h) => h.submission_id !== currentId) ?? tests[0];
    const current = tests.find((h) => h.submission_id === currentId);
    // An older report shows the other test as a later one, not as "previous".
    const later = current ? Date.parse(prev.date) > Date.parse(current.date) : false;
    return (
      <p className="text-dense text-fg-muted">
        {later ? "Later test" : "Previous test"}:{" "}
        <span className={cn(numeric, "text-fg")}>
          {fmtMarks(prev.score)}/{fmtMarks(prev.total_marks)} ({fmtPct1(prev.score, prev.total_marks)})
        </span>{" "}
        on {fmtISTDate(prev.date)}. The two papers are not equated for difficulty.
      </p>
    );
  }
  const values = tests.map(pctOf);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const y = (v: number) => 26 - ((v - lo) / (hi - lo || 1)) * 22;
  const x = (i: number) => 4 + (i / (tests.length - 1)) * 184;
  const last = values[values.length - 1];
  const label = tests.map((h) => `${fmtISTDate(h.date)} ${fmtPct1(h.score, h.total_marks)}`).join(", ");
  return (
    <div>
      <h3 className="text-sm font-semibold text-heading">Last {tests.length} tests</h3>
      <div className="mt-1 flex items-center gap-3">
        <svg viewBox="0 0 200 30" className="h-8 w-36 shrink-0" role="img" aria-label={`Score trend: ${label}`}>
          <polyline
            points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
            fill="none"
            stroke="var(--color-series-1)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <circle cx={x(values.length - 1)} cy={y(last)} r={3.5} fill="var(--color-series-1)" />
        </svg>
        <p className={cn("text-dense text-fg", numeric)}>{fmtPctValue(last)}</p>
      </div>
      <p className="mt-1 text-xs text-fg-muted">Papers are not equated for difficulty.</p>
    </div>
  );
}

/**
 * "Score against the target": a bullet chart with the band cut points, the target line (the On
 * track line or a batch target) and the batch median when there is one, then the previous tests.
 * The score itself is in the summary band above.
 */
export function ScoreHero({
  result,
  batchMedian,
  className,
}: {
  result: Result;
  /** Batch median in marks, only when the batch has 5 or more other graded students. */
  batchMedian?: number | null;
  className?: string;
}) {
  const score = result.total_score;
  const total = result.total_marks;
  const band = result.score_band;
  const pctText = fmtPct1(score, total);
  const median = band?.batch_median_marks ?? batchMedian ?? null;
  const { mode } = useReportView();
  return (
    <div className={cn("space-y-4", className)}>
      {band ? (
        <ChartFrame
          title="Score against the target"
          titleClassName="sr-only"
          className="space-y-1"
          table={{
            columns: ["Measure", "Marks"],
            rows: [
              [mode === "student" ? LABELS.score : "Observed score", `${fmtMarks(score)} (${pctText})`],
              [
                band.target_source === "batch_target" ? "Target (batch)" : "Target (On track line)",
                `${fmtMarks(band.target_marks)} (${rulePct(band.target_pct)})`,
              ],
              ...band.thresholds.map((t) => [t.label, `${fmtMarks(t.from_marks)}–${fmtMarks(t.to_marks)}`]),
              ...(median !== null ? [["Batch median", fmtMarks(median)]] : []),
            ],
          }}
        >
          <Bullet
            max={total}
            value={score}
            bands={band.thresholds.map((t) => ({ label: t.label, from: t.from_marks, to: t.to_marks }))}
            target={{
              value: band.target_marks,
              label: `Target ${fmtMarks(band.target_marks)} (${rulePct(band.target_pct)})`,
            }}
            median={median !== null ? { value: median, label: `Batch median ${fmtMarks(median)}` } : null}
            label={`Score ${fmtMarks(score)} of ${fmtMarks(total)}, ${pctText}, ${band.label}; target ${fmtMarks(band.target_marks)}`}
          />
        </ChartFrame>
      ) : (
        <p className="text-dense text-fg-muted">This batch has no score bands yet.</p>
      )}
      <Trend history={result.history} currentId={result.submission.id} result={result} />
    </div>
  );
}
