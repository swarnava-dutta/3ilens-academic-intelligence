"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { DetailDisclosure, DetailTag } from "./analytics/shared";
import { DetailItems } from "./analytics/shared";
import { CircleSlash, Clock3, Loader2, MoveRight, Plus, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { IllustrativePill } from "@/components/shared/illustrative-pill";
import { KIND_LABELS } from "@/components/students/format";
import { deleteIntervention, errorCode, errorMessage, getInterventions } from "@/lib/api";
import type { InterventionRecord, OutcomeStatus, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Notice, btnSecondary, inputClass } from "./dialog";
import { fmtIST, fmtNumber, fmtSigned } from "./format";
import { DetailPanel as FoldSection } from "./analytics/shared";
import { ReportInterventionDialog } from "./record-intervention-dialog";

const STATUS_LOOK: Record<OutcomeStatus, { label: string; Icon: LucideIcon; tone: string; title: string }> = {
  pending: {
    label: "Pending",
    Icon: Clock3,
    tone: "bg-sunken text-fg",
    title: "No later test for this student yet.",
  },
  improved: {
    label: "Improved",
    Icon: TrendingUp,
    tone: "bg-ok-50 text-ok-600",
    title: "Topic mastery rose on the next test that covered the topic.",
  },
  flat: {
    label: "Flat",
    Icon: MoveRight,
    tone: "bg-warn-50 text-warn-700",
    title: "Topic mastery barely changed on the next test that covered the topic.",
  },
  declined: {
    label: "Declined",
    Icon: TrendingDown,
    tone: "bg-bad-50 text-bad-600",
    title: "Topic mastery fell on the next test that covered the topic.",
  },
  not_assessed: {
    label: "Not assessed",
    Icon: CircleSlash,
    tone: "bg-sunken text-fg",
    title: "Later tests did not cover this topic.",
  },
};

function OutcomeStatusChip({ status }: { status: OutcomeStatus }) {
  const look = STATUS_LOOK[status] ?? STATUS_LOOK.pending;
  return (
    <DetailTag
      title={look.title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-medium",
        look.tone,
      )}
    >
      <look.Icon className="size-3" aria-hidden />
      {look.label}
    </DetailTag>
  );
}

function pctText(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? `${fmtNumber(n)}%` : "—";
}

function RecordRow({ rec, onDeleted }: { rec: InterventionRecord; onDeleted: () => void }) {
  const staff = useStaffRoutes();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const o = rec.outcome;

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteIntervention(rec.id);
      onDeleted();
    } catch (err) {
      setError(errorCode(err) === "unknown_intervention" ? "Already deleted - reload the page." : errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <li className="py-3 first:pt-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-heading">{rec.topic}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums text-fg-muted">
            <span className="font-medium text-fg">{KIND_LABELS[rec.kind] ?? rec.kind}</span>
            <span>
              by {rec.applied_by}, {fmtIST(rec.applied_at)}
            </span>
            <span>, {rec.hours !== null ? `${fmtNumber(rec.hours)} h` : "hours not recorded"}</span>
            <span>
             , compliance {rec.compliance !== null ? `${Math.round(rec.compliance * 100)}%` : "not recorded"}
            </span>
            <span>, source {rec.source}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {rec.is_demo ? <IllustrativePill label="Sample data" title="Synthetic sample intervention record." /> : null}
          <OutcomeStatusChip status={rec.outcome_status} />
          {confirming ? (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => void remove()}
                disabled={busy}
                className="inline-flex h-11 sm:h-8 items-center gap-1 rounded-control bg-bad-600 px-2.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-bad-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60"
              >
                {busy ? <Loader2 className="size-3 animate-spin" aria-hidden strokeWidth={1.75} /> : null}
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="h-11 sm:h-8 rounded-control border border-line-strong bg-surface px-2.5 text-xs font-medium text-fg transition-colors duration-150 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="grid h-11 sm:h-8 w-11 sm:w-8 place-items-center rounded-control text-fg-muted transition-colors duration-150 hover:bg-bad-50 hover:text-bad-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              aria-label={`Delete the ${rec.topic} intervention`}
              title="Delete this record"
            >
              <Trash2 className="size-4" aria-hidden strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
      <DetailDisclosure className="mt-2" summary={`Recorded Action · ${rec.topic}`}><p className="whitespace-pre-wrap">{rec.action}</p></DetailDisclosure>
      {rec.note ? <DetailDisclosure className="mt-1" summary="Intervention Note">{rec.note}</DetailDisclosure> : null}

      {o ? (
        <div className="mt-2 space-y-1 border-t border-line-soft pt-2 text-sm text-fg">
          <p>
            Topic mastery baseline <span className="font-semibold tabular-nums">{pctText(o.baseline_mastery)}</span> to{" "}
            <span className="font-semibold tabular-nums">{pctText(o.follow_up_mastery)}</span> on{" "}
            <Link
              href={staff.report(o.follow_up_submission_id)}
              className="rounded-tag font-medium text-accent-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {o.follow_up_test}
            </Link>{" "}
            (<span className="font-semibold tabular-nums">{fmtSigned(o.mastery_change)} pts</span>)
          </p>
          {o.predicted_gain_pct !== null ? (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
              <span>
                predicted {fmtSigned(o.predicted_gain_pct)} pts
                {o.roi_accuracy !== null ? `, actual/predicted ${fmtNumber(o.roi_accuracy, 2)}` : ""}
              </span>
              <IllustrativePill />
            </p>
          ) : null}
        </div>
      ) : rec.predicted_gain_pct !== null ? (
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <span>
            Baseline {pctText(rec.baseline_mastery)}, predicted {fmtSigned(rec.predicted_gain_pct)} pts after{" "}
            {rec.hours !== null ? `${fmtNumber(rec.hours)} h` : "the planned hours"}
          </span>
          <IllustrativePill />
        </p>
      ) : null}
      {error ? <Notice className="mt-2">{error}</Notice> : null}
    </li>
  );
}

/**
 * "Interventions" (FR-4.13): teaching actions recorded against this result and what happened to
 * the topic on the student's next test. Observational - not proof the action caused the change.
 */
export function InterventionsPanel({ result }: { result: Result }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const topics = [...result.topic_mastery].sort((a, b) => a.mastery - b.mastery);
  const [topic, setTopic] = useState(result.roi_recommendations[0]?.topic ?? topics[0]?.topic ?? "");
  // The API returns each new record with its outcome, so the list updates without a report reload.
  const [list, setList] = useState<InterventionRecord[]>(() => result.interventions ?? []);
  const records = [...list].sort((a, b) => b.applied_at.localeCompare(a.applied_at) || b.id - a.id);

  async function refreshLog() {
    setRefreshError(null);
    try {
      setList(await getInterventions({ submission_id: result.submission.id }));
    } catch (err) {
      setRefreshError(errorMessage(err));
    }
  }

  return (
    <FoldSection
      id="interventions-log"
      title="Intervention Log"
      description="What was done for each topic, and the topic's mastery on the next test that covered it."
      action={
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <label className="grid min-w-0 gap-1 text-xs font-medium text-fg">
            Chapter
            <select className={cn(inputClass, "min-h-11 w-full max-w-64")} value={topic} onChange={(e) => setTopic(e.target.value)} disabled={!topics.length}>
              {topics.map((item) => <option key={item.topic} value={item.topic}>{item.topic}</option>)}
            </select>
          </label>
          <button type="button" className={cn(btnSecondary, "min-h-11 whitespace-nowrap")} onClick={() => setOpen(true)} disabled={!topics.length}>
            <Plus className="size-4" aria-hidden strokeWidth={1.75} />
            Log intervention
          </button>
        </div>
      }
    >
      {notice ? (
        <Notice tone="ok" className="mb-3">
          {notice}
        </Notice>
      ) : null}
      {refreshError ? <Notice className="mb-3">Could not refresh the intervention log. {refreshError} <button type="button" onClick={() => void refreshLog()} className={cn(btnSecondary, "min-h-11")}>Try again</button></Notice> : null}
      {records.length === 0 ? (
        <p className="text-sm text-fg-muted">
          No interventions recorded for this result yet. Log a teaching action for a chapter; the next
          test that covers the topic shows whether it moved.
        </p>
      ) : (
        <ul className="divide-y divide-line-soft">
          <DetailItems>{records.map((rec) => (
            <RecordRow
              key={rec.id}
              rec={rec}
              onDeleted={() => {
                setNotice(`Deleted the ${rec.topic} intervention.`);
                setList((prev) => prev.filter((r) => r.id !== rec.id));
              }}
            />
          ))}
        </DetailItems></ul>
      )}
      <Notice tone="info" className="mt-3">
        Observational: students and topics were not randomised, so a change is not proof the intervention caused it.
        Predicted gains are estimates from the study planner.
      </Notice>

      <ReportInterventionDialog
        open={open}
        onClose={() => setOpen(false)}
        result={result}
        initialTopic={topic}
        onLogged={(count) => {
          if (count > 0) setNotice(`Intervention logged for ${count} ${count === 1 ? "student" : "students"}.`);
          void refreshLog();
        }}
      />
    </FoldSection>
  );
}
