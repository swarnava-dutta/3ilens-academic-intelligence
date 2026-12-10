"use client";

import type { ReactNode } from "react";
import { clampPct, formatConfidence, inr } from "@/lib/format";
import type { Result } from "@/lib/types";
import { URGENCY_LABELS } from "@/components/shared/urgency-badge";
import { cn } from "@/lib/utils";
import { NET_TOTAL_TITLE, OUTCOME_LOOK, fmtNumber, fmtPct1, fmtSeconds, safeNumber } from "./format";
import { realMinus } from "./patterns/shared";
import { MeterBar } from "./primitives";

/** One figure in the KPI strip: label, value, one detail line. */
function Figure({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div title={title} className="min-w-0 bg-surface px-4 py-3">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-1 space-y-1">{children}</dd>
    </div>
  );
}

const value = "text-base font-semibold leading-tight tabular-nums text-heading";
const detail = "text-xs leading-snug text-fg-muted";

/** Marks deducted by negative marking across the paper (MCQ penalties). */
function totalPenalty(result: Result): number {
  return result.question_evaluations.reduce((sum, q) => sum + Math.max(0, safeNumber(q.penalty)), 0);
}

function OutcomeSplit({ result }: { result: Result }) {
  const o = result.outcome_counts;
  const mcq = result.question_evaluations.some((q) => q.question_type === "mcq");
  const total = Math.max(1, o.full + o.partial + o.zero + o.blank);
  const parts = [
    { key: "FULL" as const, n: o.full },
    { key: "PARTIAL" as const, n: o.partial },
    { key: "ZERO" as const, n: o.zero },
    { key: "BLANK" as const, n: o.blank },
  ];
  // MCQ papers: right / wrong / blank / bonus (the bonus questions sit inside "full").
  const right = o.right ?? o.full;
  const bonus = o.bonus ?? 0;
  const wrong = o.wrong ?? o.zero;
  return (
    <>
      {mcq ? (
        <>
          <p className={value}>
            {right} <span className="text-sm font-normal text-fg-muted">right</span>, {wrong}{" "}
            <span className="text-sm font-normal text-fg-muted">wrong</span>
          </p>
          <p className={cn(detail, "tabular-nums")}>
            {o.blank} blank{bonus ? `, ${bonus} bonus` : ""}
          </p>
        </>
      ) : (
        <>
          <p className={value}>
            {o.full} <span className="text-sm font-normal text-fg-muted">full</span>, {o.partial}{" "}
            <span className="text-sm font-normal text-fg-muted">partial</span>
          </p>
          <p className={cn(detail, "tabular-nums")}>
            {o.zero} zero, {o.blank} not attempted
          </p>
        </>
      )}
      <div
        className="flex h-1.5 w-full gap-px overflow-hidden rounded-tag bg-line-soft [print-color-adjust:exact]"
        role="img"
        aria-label={
          mcq
            ? `Outcomes: ${right} right, ${wrong} wrong, ${o.blank} blank${bonus ? `, ${bonus} bonus` : ""}`
            : `Outcomes: ${o.full} full, ${o.partial} partial, ${o.zero} zero, ${o.blank} not attempted`
        }
      >
        {parts.map((p) =>
          p.n > 0 ? (
            <span key={p.key} className={cn("h-full", OUTCOME_LOOK[p.key].fill)} style={{ width: `${(p.n / total) * 100}%` }} />
          ) : null,
        )}
      </div>
    </>
  );
}

/**
 * KPI strip: score, observed %, outcome split, extraction coverage, processing cost and
 * end-to-end latency against the BRD acceptance targets (Rs 5 / learner, 5 minutes / learner).
 */
export function StatCards({ result }: { result: Result }) {
  const total = safeNumber(result.total_marks);
  const score = safeNumber(result.total_score);
  const pct = clampPct(result.percentage);
  const isDemo = result.submission.is_demo;
  const ex = result.extraction;
  const cost = result.cost;
  const lat = result.latency;
  const thresholdPct = Math.round(ex.threshold * 100);
  const costValue = cost.llm_cost_inr;
  const costOk = cost.within_target ?? (costValue === null ? null : costValue <= cost.target_inr);
  const latOk = lat.within_target ?? (lat.seconds === null ? null : lat.seconds <= lat.target_seconds);
  const topicCount = result.topic_mastery.length;
  const penalty = totalPenalty(result);
  const markingRule = result.scoring_controls?.marking_rule || "Partial credit in 0.5 steps; totals summed server-side.";

  return (
    <div className="space-y-2 print:break-inside-avoid">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-control border border-line bg-line-soft md:grid-cols-3 xl:grid-cols-6 print:grid-cols-6">
        <Figure label="Score" title={score < 0 || penalty > 0 ? NET_TOTAL_TITLE : undefined}>
          <p className={cn(value, score < 0 && "text-bad-600")}>
            {fmtNumber(score)} <span className="text-sm font-normal text-fg-muted">/ {fmtNumber(total)}</span>
          </p>
          {penalty > 0 ? (
            <p className="text-xs font-medium tabular-nums text-bad-600">{fmtNumber(-penalty)} from negative marking</p>
          ) : (
            <p className={detail}>Marks · awaiting faculty release</p>
          )}
        </Figure>

        <Figure label="Observed score" title="Screening result, not certified competency">
          <p className={value}>{fmtPct1(score, total)}</p>
          <p className={detail}>
            {result.score_band?.label ?? URGENCY_LABELS[result.urgency]}, across {topicCount}{" "}
            {topicCount === 1 ? "topic" : "topics"}
          </p>
          <MeterBar size="sm" percent={pct} label={`Observed score ${fmtPct1(score, total)}`} fillClass="bg-series-1" />
        </Figure>

        <Figure label="Question outcomes">
          <OutcomeSplit result={result} />
        </Figure>

        <Figure label="Extraction coverage">
          <p className={value}>
            {ex.mapped} <span className="text-sm font-normal text-fg-muted">/ {ex.total_questions} mapped</span>
          </p>
          <p className={detail}>
            {isDemo ? (
              "Synthetic transcript, no OCR run"
            ) : (
              <>
                Mean OCR <span className="tabular-nums text-fg">{formatConfidence(ex.mean_confidence)}</span>,{" "}
                <span className={cn("tabular-nums", ex.below_threshold > 0 ? "font-medium text-warn-700" : "text-fg")}>
                  {ex.below_threshold}
                </span>{" "}
                below {thresholdPct}%
              </>
            )}
          </p>
          {ex.ocr_cache_hit ? <p className={detail}>OCR cache hit, no vision call (Rs 0.00)</p> : null}
        </Figure>

        <Figure label="Processing cost">
          {isDemo || cost.synthetic ? (
            <>
              <p className={cn(value, "text-fg-muted")}>Rs 0.00</p>
              <p className={detail}>Synthetic, no AI call</p>
            </>
          ) : costValue === null ? (
            <>
              <p className={cn(value, "text-fg-muted")}>—</p>
              <p className={detail}>No per-call cost recorded</p>
            </>
          ) : (
            <>
              <p className={value}>{inr(costValue)}</p>
              <p className={cn("text-xs font-medium tabular-nums", costOk ? "text-ok-600" : "text-warn-700")}>
                {costOk ? "Within" : "Above"} {inr(cost.target_inr)} target, {cost.calls} {cost.calls === 1 ? "call" : "calls"}
              </p>
              <MeterBar
                size="sm"
                percent={(costValue / Math.max(cost.target_inr, 0.01)) * 100}
                label="Cost against the target"
                valueText={`${inr(costValue)} of ${inr(cost.target_inr)}`}
                fillClass={costOk ? "bg-ok-600" : "bg-warn-500"}
              />
            </>
          )}
        </Figure>

        <Figure label="End-to-end latency">
          {isDemo ? (
            <>
              <p className={cn(value, "text-fg-muted")}>—</p>
              <p className={detail}>Synthetic, no pipeline run</p>
            </>
          ) : lat.seconds === null ? (
            <>
              <p className={cn(value, "text-fg-muted")}>—</p>
              <p className={detail}>Start/finish times not recorded</p>
            </>
          ) : (
            <>
              <p className={value}>{fmtSeconds(lat.seconds)}</p>
              <p className={cn("text-xs font-medium tabular-nums", latOk ? "text-ok-600" : "text-warn-700")}>
                {latOk ? "Within" : "Over"} {fmtSeconds(lat.target_seconds)} target
              </p>
              <MeterBar
                size="sm"
                percent={(lat.seconds / Math.max(lat.target_seconds, 1)) * 100}
                label="Latency against the target"
                valueText={`${fmtSeconds(lat.seconds)} of ${fmtSeconds(lat.target_seconds)}`}
                fillClass={latOk ? "bg-ok-600" : "bg-warn-500"}
              />
            </>
          )}
        </Figure>
      </dl>
      <p className="text-xs leading-snug text-fg-muted">
        {realMinus(markingRule).replace(/\.?\s*$/, ".")} Observed score is a screening result, not certified competency. Blank answers count in the
        denominator; mapping is not approval. Targets per learner: under {inr(cost.target_inr)} and{" "}
        {fmtSeconds(lat.target_seconds)}.
      </p>
    </div>
  );
}
