"use client";

import Link from "next/link";
import { CircleAlert, CircleX, Hourglass, LoaderCircle, UserCheck, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { needsInputNote } from "@/components/student/format";
import { QuestionPaperUpload, needsQuestionPaper } from "./question-paper-upload";
import { ReviewEditor } from "./review-editor";
import { PageHeader, Stepper, btn, panel, type Step } from "@/components/ui";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { ResultPending } from "@/lib/types";
import { PROCESSING_FLOW, PROCESSING_LABEL, processingState, type ProcessingState } from "./processing-state";

/** What each state means for the student, in one or two plain sentences. */
const EXPLAIN: Record<ProcessingState, string> = {
  received: "Your paper is in the queue. Reading starts in a moment.",
  validating: "The pages are being read and matched to the question paper and its answer key.",
  scoring: "Your answers are being marked against the answer key. The report follows.",
  needs_input:
    "Some answers could not be read clearly enough to mark on their own. Your teacher checks them against your pages before any marks are given. Nothing is needed from you now.",
  failed:
    "This paper could not be read and marked, so no marks were given. Upload it again with clearer photos or a scan, one page per image.",
  ready: "Your report is ready.",
};

/**
 * Received, Validating, Scoring, Report ready, in order. Needs input takes Scoring's place (the
 * pages were read, marking waits on a teacher); Failed takes the place after Received, and nothing
 * after it is shown as coming.
 */
function stepsFor(state: ProcessingState): Step[] {
  const at = (id: ProcessingState, st: Step["state"]): Step => ({ id, label: PROCESSING_LABEL[id], state: st });
  if (state === "failed") return [at("received", "done"), at("failed", "error")];
  if (state === "needs_input") {
    return [at("received", "done"), at("validating", "done"), at("needs_input", "current"), at("ready", "upcoming")];
  }
  const index = PROCESSING_FLOW.indexOf(state);
  return PROCESSING_FLOW.map((id, i) => at(id, i < index ? "done" : i === index ? "current" : "upcoming"));
}

/**
 * The student's view of a paper that is not graded yet: the stage it is in (Received, Validating,
 * Needs input, Scoring, Report ready, Failed) and the next step. No staff controls, pipeline
 * internals or reading scores. The report loader polls and swaps this for the report when it is ready.
 */
export function StudentStatusView({ pending, breadcrumbs }: { pending: ResultPending; breadcrumbs?: ReactNode }) {
  const [reviewing, setReviewing] = useState(false);
  const s = pending.submission;
  const status = pending.status ?? s.status;
  // A 202 with COMPLETED means the report row is still being written: still scoring.
  const state: ProcessingState = status === "COMPLETED" ? "scoring" : processingState({ ...s, status });
  const side = state === "needs_input" || state === "failed";
  const steps = stepsFor(state);
  const withheld = pending.withheld === "awaiting_release";
  const own = s.origin === "student";
  const moving = !side && !withheld;
  const explanation = withheld
    ? "Your teacher reviews the marks before you see them. This page shows the report once it is released."
    : state === "needs_input"
      ? needsInputNote(s)
      : EXPLAIN[state];

  const look: { Icon: LucideIcon; ring: string } = withheld
    ? { Icon: UserCheck, ring: "bg-ok-50 text-ok-600" }
    : state === "failed"
      ? { Icon: CircleX, ring: "bg-bad-50 text-bad-700" }
      : state === "needs_input"
        ? { Icon: CircleAlert, ring: "bg-warn-50 text-warn-700" }
        : { Icon: Hourglass, ring: "bg-accent-50 text-kpi-icon" };
  const title = withheld ? "Marked: waiting for your teacher" : PROCESSING_LABEL[state];
  // Held for the question paper: adding it is the one next step (no re-upload, no self-check).
  const questions = !withheld && state === "needs_input" && needsQuestionPaper({ ...s, status });
  // Demo rows have no stored sheet to grade again.
  const paperUpload = questions && !s.is_demo;
  // One primary action: upload again (failed, or own practice that needs input), else back to the list.
  const uploadAgain = state === "failed" || (own && state === "needs_input" && !questions);

  return (
    <div>
      <PageHeader
        breadcrumbs={breadcrumbs}
        title={withheld ? "Marked: waiting for your teacher" : "Your report is not ready yet"}
        description={`Uploaded ${formatDateTime(s.created_at)}${s.is_demo ? " · sample record" : ""}`}
      />
      <section aria-labelledby="student-status-title" className={cn(panel, "mx-auto max-w-2xl px-4 py-6 text-center sm:px-6")}>
        <span aria-hidden className={cn("mx-auto grid size-14 place-items-center rounded-full", look.ring)}>
          <look.Icon className="size-7" strokeWidth={1.75} />
        </span>
        <h2 id="student-status-title" className="mt-3 text-lg font-bold tracking-[-0.02em] text-heading">{title}</h2>
        {moving ? <p className="mt-0.5 text-dense text-fg-muted">This page updates by itself.</p> : null}
        <div className="mt-4 space-y-4 text-left" aria-live="polite">
          {withheld ? null : <Stepper steps={steps} label="Where your paper is" />}
          <p className="flex items-start justify-center gap-2 text-center text-sm text-fg">
            {moving ? (
              <LoaderCircle
                className="mt-0.5 size-4 shrink-0 text-primary motion-safe:animate-spin"
                strokeWidth={1.75}
                aria-hidden
              />
            ) : null}
            <span>{explanation}</span>
          </p>
          <p className="text-center text-xs text-fg-muted">Most sheets are graded within a few minutes. If this page has not changed for a day, ask your teacher.</p>
          {reviewing ? <ReviewEditor submission={s} self onChanged={() => window.location.reload()} /> : null}
          {paperUpload ? <QuestionPaperUpload submissionId={s.id} student variant="primary" onDone={() => window.location.reload()} className="items-center text-center" /> : null}
          <div className="flex flex-wrap justify-center gap-2">
            {uploadAgain ? (
              <Link href={`${routes.student.upload}#upload`} className={btn.primary}>
                Upload it again
              </Link>
            ) : null}
            {own && state === "needs_input" && !withheld && !questions ? (
              <button type="button" className={btn.secondary} onClick={() => setReviewing((open) => !open)} aria-expanded={reviewing}>
                Check the answers yourself
              </button>
            ) : null}
            <Link href={routes.student.reports} className={uploadAgain || paperUpload ? btn.secondary : btn.primary}>
              Back to My Results
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
