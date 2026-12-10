"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { CircleCheck, Coins, TriangleAlert } from "lucide-react";
import { BarList } from "@/components/charts";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Tag } from "@/components/ui/tag";
import { numOrNull } from "@/lib/coerce";
import { inr } from "@/lib/format";
import type { OwnerDashboard } from "@/lib/types";
import { fmt } from "./format";
import { Figure } from "./kpis";
import { ageText, Disclosure } from "./owner-ui";

function Row({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 border-b border-border-soft py-2 last:border-b-0 sm:items-baseline">
      <dt className="text-dense text-fg-muted">{label}</dt>
      <dd className="text-right text-sm font-medium tabular-nums text-heading">{value}</dd>
      {children ? <dd className="col-span-2 min-w-0 break-words text-xs text-fg-muted">{children}</dd> : null}
    </div>
  );
}

/** This institution's AI cost per graded live sheet against the target (Cost & speed and Pilot evidence). */
export function sheetCost(data: OwnerDashboard) {
  const ops = data.operations;
  const spend = data.spend ?? null;
  const target = numOrNull(spend?.target_inr ?? ops?.target_inr) ?? 5;
  const perSheet = numOrNull(spend ? spend.per_graded_sheet_inr : ops?.avg_cost_per_student_inr);
  return { target, perSheet, over: perSheet !== null && perSheet > target };
}

/**
 * Cost & speed: this institution's AI cost per sheet against the target, its AI spend by purpose,
 * grading time, tick-reading confidence, and sheet and release counts. Platform calls recorded
 * without an institution are not the owner's bill, so they are left out. The only place on the
 * page that counts sheets rather than students.
 */
export function CostPanel({ data }: { data: OwnerDashboard }) {
  const [details, setDetails] = useState(false);
  const [allSpend, setAllSpend] = useState(false);
  const t = data.totals;
  const ops = data.operations;
  const spend = data.spend ?? null;
  const release = data.release ?? null;
  const { target, perSheet, over } = sheetCost(data);
  const latencyTarget = numOrNull(ops?.target_latency_seconds) ?? 300;
  const p95 = numOrNull(ops?.p95_latency_seconds);
  const scope = data.operations_scope ?? null;
  // Prefer live sheets for confidence (latency already is live-only); say how many sheets each figure covers.
  const liveConfidence = scope && scope.live_confidence_sheets > 0 ? numOrNull(scope.live_confidence) : null;
  const confidence = liveConfidence ?? numOrNull(ops?.mean_ocr_confidence);
  const latencyN = scope?.latency_sheets ?? null;
  const sheetsText = (n: number, live = true) => `${n} ${live ? "live " : ""}sheet${n === 1 ? "" : "s"}`;
  const confidenceHint =
    liveConfidence !== null && scope
      ? `Mean over ${sheetsText(scope.live_confidence_sheets)}` +
        (scope.confidence_sample_sheets > 0 && numOrNull(ops?.mean_ocr_confidence) !== null
          ? `; ${fmt((numOrNull(ops?.mean_ocr_confidence) ?? 0) * 100, 0)}% with ${scope.confidence_sample_sheets} sample`
          : "")
      : scope && scope.confidence_sheets > 0
        ? `Mean over ${sheetsText(scope.confidence_sheets, false)}${scope.confidence_sample_sheets ? ` (${scope.confidence_sample_sheets} sample)` : ""}`
        : "Mean over graded sheets";
  const latencyHint =
    latencyN !== null && latencyN < 5
      ? `Average of ${sheetsText(latencyN)}, target ${fmt(latencyTarget, 0)} s`
      : `Average; p95 ${p95 === null ? "—" : `${fmt(p95, 0)} s`}${latencyN !== null ? `, ${sheetsText(latencyN)}` : ""}, target ${fmt(latencyTarget, 0)} s`;
  const superseded = release ? Math.max(0, release.sheets_provisional - release.students_awaiting) : 0;

  const bars = spend
    ? [
        { label: "Grading", value: spend.grading_inr },
        ...spend.institution_other_by_purpose.map((p) => ({ label: cap(p.label), value: p.cost_inr })),
      ].filter((b) => b.value > 0)
    : [];
  const barMax = Math.max(0, ...bars.map((b) => b.value));

  return (
    <Panel id="cost" title="Cost & speed" icon={Coins} description="This institution's traced AI calls and grading speed" className="scroll-mt-20" bodyClassName="grid gap-4 min-[1101px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="min-w-0">
        <div className="mb-3 rounded-control border border-border bg-kpi p-3">
          <Figure label="AI cost per graded live sheet" value={perSheet === null ? "—" : inr(perSheet)} tone={over ? "rose" : "default"} hint={
            <span className="inline-flex flex-wrap items-center gap-2">
              {perSheet === null ? `No traced live sheet yet; target ${inr(target)}` : <Tag tone={over ? "bad" : "ok"} icon={over ? TriangleAlert : CircleCheck}>{over ? "Over" : "Within"} the {inr(target)} target</Tag>}
              {spend ? `${spend.live_graded_sheets} traced live sheet${spend.live_graded_sheets === 1 ? "" : "s"}` : null}
            </span>
          } />
        </div>
        <dl className="mt-1">
          <Row label="AI spend, this institution" value={inr(spend ? spend.grading_inr + spend.institution_other_inr : ops?.total_cost_inr)}>
            {spend ? `Grading, ${spend.grading_calls} call${spend.grading_calls === 1 ? "" : "s"}` : `${ops?.calls ?? 0} calls`}
          </Row>
          <Row
            label="Grading time per sheet"
            value={ops?.avg_latency_seconds === null || ops?.avg_latency_seconds === undefined ? "—" : `${fmt(ops.avg_latency_seconds, 0)} s`}
          >
            {p95 !== null && p95 > latencyTarget ? (
              <span className="text-warning">{latencyHint}</span>
            ) : (
              latencyHint
            )}
          </Row>
          <Row label="Tick-reading confidence" value={confidence === null ? "—" : `${fmt(confidence * 100, 0)}%`}>
            {confidenceHint}
          </Row>
          <div id="owner-sheet-operations" hidden={!details}>
          <Row
            label="Sheets graded"
            value={
              <>
                {t.completed}
                <span className="font-normal text-fg-muted">/{t.submissions}</span>
              </>
            }
          >
            {t.human_review} held, {t.failed} failed, {t.processing} processing
          </Row>
          <Row
            label="Sheets released"
            value={
              <>
                {release ? release.sheets_released : t.released}
                <span className="font-normal text-fg-muted">/{(release ? release.sheets_released + release.sheets_provisional : t.released + t.provisional)}</span>
              </>
            }
          >
            {release && release.sheets_provisional > 0
              ? `${release.students_awaiting} provisional sheet${release.students_awaiting === 1 ? " is a" : "s are"} students' latest report${release.students_awaiting === 1 ? "" : "s"}, oldest waiting ${ageText(release.oldest_days)}` +
                (superseded > 0 ? `; ${superseded} older sheet${superseded === 1 ? " is" : "s are"} superseded by a newer test` : "")
              : release
                ? "Every latest report is released"
                : `${t.provisional} provisional`}
          </Row>
          </div>
        </dl>
        <Disclosure open={details} onToggle={() => setDetails((v) => !v)} controls="owner-sheet-operations">
          {details ? "Hide sheet counts" : "View sheet counts"}
        </Disclosure>
      </div>

      {spend ? (
        <section aria-labelledby="owner-spend-title" className="min-w-0">
          <h4 id="owner-spend-title" className="mb-2 text-sm font-semibold text-heading">AI spend by purpose</h4>
          <div id="owner-spend-breakdown">
            {bars.length ? <BarList items={(allSpend ? bars : bars.slice(0, 5)).map((b) => ({ label: b.label, value: b.value, max: barMax, valueLabel: inr(b.value) }))} /> : <p className="text-dense text-fg-muted">No AI spend recorded for this institution yet.</p>}
          </div>
          {bars.length > 5 ? <Disclosure open={allSpend} onToggle={() => setAllSpend((v) => !v)} controls="owner-spend-breakdown">{allSpend ? "Show fewer" : `View all ${bars.length} purposes`}</Disclosure> : null}
          {data.is_demo ? (
            <Notice className="mt-3">
              Sample sheets are generated locally and cost nothing; spend comes from the provider calls recorded for live
              sheets and answer keys.
            </Notice>
          ) : null}
        </section>
      ) : null}
    </Panel>
  );
}

function cap(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}
