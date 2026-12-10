"use client";

import { DetailDisclosure, DetailPanel } from "./analytics/shared";
import { ClipboardCheck, Loader2, RotateCcw, Timer, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useOcrThreshold } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { errorCode, errorMessage, retrySubmission } from "@/lib/api";
import { formatConfidence, formatDateTime } from "@/lib/format";
import type { ProcessingLogEntry, ResultPending } from "@/lib/types";
import { cn, reviewHold, type ReviewHold } from "@/lib/utils";
import { AuditTrailCard } from "./audit-trail";
import { humanizeStep } from "./format";
import { PIPELINE_STAGES, PipelineStepper, VOICE_PIPELINE_STAGES, stageStates, type StageState } from "./pipeline-stepper";
import { Notice, btnPrimary } from "./dialog";
import { MeterBar } from "./primitives";
import { DetailTag as Pill } from "./analytics/shared";
import { ReportHeader } from "./report-header";
import { RerunControl } from "./rerun-control";
import { ReviewEditor } from "./review-editor";
import { SourcesPanel } from "./sources-panel";
import { SubmissionDetailsCard } from "./submission-details";
import { rubricLabel as formatRubricLabel, useRubric } from "./use-rubric";
import { QuestionPaperUpload, needsQuestionPaper } from "./question-paper-upload";
import { reviewReasonText } from "@/components/student/format";

/** How older builds held a sheet with no answers (the mean of zero answer confidences). */
const STALE_ZERO_HOLD = "OCR confidence 0.00 is below";

/** The backend may add a processing log to the 202 body; render it when present. */
function pendingLog(pending: ResultPending): ProcessingLogEntry[] {
  const log = (pending as ResultPending & { processing_log?: unknown }).processing_log;
  return Array.isArray(log) ? (log as ProcessingLogEntry[]) : [];
}

function FactTile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 bg-kpi px-4 py-3">
      <p className="text-xs text-fg-muted">{label}</p>
      <div className="mt-1 text-figure font-bold text-heading">{children}</div>
    </div>
  );
}

function HumanReviewPanel({
  pending,
  states,
  rubricText,
  questionCount,
  onChanged,
}: {
  pending: ResultPending;
  states: StageState[] | null;
  /** The answer key's label, e.g. "NEET Mock 12, custom-3" (or "Rubric 3" until the rubric list loads). */
  rubricText: string;
  questionCount: number | null;
  onChanged: () => void;
}) {
  const s = pending.submission;
  const confidence = s.ocr_confidence;
  const thresholdRatio = useOcrThreshold();
  const threshold = Math.round(thresholdRatio * 100);
  const flagged = s.flagged_pages ?? [];
  const voice = s.input_kind === "voice";
  // One reviewer name for the transcript review and the re-run.
  const [reviewer, setReviewer] = useState("");
  // Held for another reason than low confidence (another paper, no answers found, a mostly blank
  // sheet): the reason leads and the confidence is only a fact tile.
  const hold = reviewHold(s, thresholdRatio);
  const reason = (s.error_message || pending.detail || "").trim();
  // Nothing to measure: a voice answer with no mapped part, or an older row that stored 0 for "no answers".
  const unmeasured = hold === "no_answers" && (confidence === null || confidence === 0);
  // With no answers the sheet confidence is the pages' legibility (newer API builds).
  const confidenceLabel = voice
    ? "Transcript confidence"
    : hold === "no_answers" && !unmeasured
      ? "Page legibility"
      : "OCR confidence";
  const low = !unmeasured && confidence !== null && confidence < thresholdRatio;
  // Demo rows have no stored upload to re-run.
  const canRerun = !s.is_demo;
  const rerunLeads = canRerun && (hold === "paper" || hold === "no_answers");
  const questions = needsQuestionPaper(s);
  // An older build held this legible sheet as "OCR confidence 0.00" (the mean of no answers); the
  // audit trail keeps that line above the start-up re-check that recorded the real reason. Only
  // explained for the holds that re-check can set (no answers, another paper), and only when the
  // log really has that line.
  const staleZero =
    (hold === "no_answers" || hold === "paper") &&
    pendingLog(pending).some((e) => (e.message ?? "").startsWith(STALE_ZERO_HOLD));
  return (
    <DetailPanel id="review-status" titleId="review-title" title="Needs your check" icon={ClipboardCheck} tone="warn">
      <div>
        <div className="min-w-0">
          <p className="text-dense text-warn-700">
            {hold === "paper" ? "Paper check" : hold === "no_answers" ? "Answer key check" : questions ? "Question paper needed" : "Low reading confidence"}
          </p>
          {hold !== "confidence" ? (
            <HoldReason
              hold={hold}
              reason={reason}
              voice={voice}
              reordered={s.review_reason === "paper_reordered"}
              questions={questions}
              staleZero={staleZero}
              noFlaggedPages={flagged.length === 0}
              canRerun={canRerun}
              rubricText={rubricText}
              questionCount={questionCount}
            />
          ) : (
            <>
              <DetailDisclosure summary="Reading Confidence & Next Step" className="mt-2">
                {voice ? "Transcript confidence for this voice answer" : "OCR confidence for this answer sheet"} is{" "}
                <strong>{formatConfidence(confidence)}</strong>
                {!voice && flagged.length ? (
                  <>
                    {" "}
                    with page{flagged.length === 1 ? "" : "s"} <strong>{flagged.join(", ")}</strong> below
                  </>
                ) : (
                  ", below"
                )}{" "}
                the <strong>{threshold}%</strong> threshold required for automated grading
                {voice ? "" : " (any page below it routes the sheet here)"}. To protect grading accuracy, AI rubric
                evaluation was skipped and no marks were published. Review the transcript below, then approve or
                correct it to grade, or request a {voice ? "new recording" : "rescan"}.
              </DetailDisclosure>
              {pending.detail ? <p className="mt-2 text-sm text-fg-muted">System note: {pending.detail}</p> : null}
            </>
          )}
          {questions && canRerun ? <QuestionPaperUpload submissionId={s.id} onDone={onChanged} className="mt-4" /> : null}
          {rerunLeads ? (
            <RerunControl
              lead
              className="mt-4 max-w-3xl"
              submission={s}
              onChanged={onChanged}
              reviewer={reviewer}
              onReviewerChange={setReviewer}
            />
          ) : null}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-control border border-line bg-line-soft sm:grid-cols-2 lg:grid-cols-4">
        <FactTile label={confidenceLabel}>
          {unmeasured ? (
            <>
              <span className="text-base">Not measured</span>
              <p className="mt-1 text-xs font-normal text-fg-muted">
                {voice ? "No part of the recording matched a question" : "No answer was transcribed"}
              </p>
            </>
          ) : (
            <>
              <span className={cn("text-figure tabular-nums", low ? "text-warn-700" : "text-heading")}>
                {formatConfidence(confidence)}
              </span>
              <MeterBar
                className="mt-2"
                size="sm"
                percent={confidence === null ? 0 : confidence * 100}
                label={`${confidenceLabel} against the auto-grade threshold`}
                valueText={`${formatConfidence(confidence)}; threshold ${threshold}%`}
                fillClass={low ? "bg-warn-500" : "bg-canvas0"}
                trackClass={low ? "bg-warn-50" : "bg-sunken"}
                markerPercent={threshold}
                markerLabel={`Threshold ${threshold}%`}
              />
            </>
          )}
        </FactTile>
        <FactTile label="Auto-grade threshold">
          <span className="text-figure tabular-nums">{threshold}%</span>
          <p className="mt-1 text-xs font-normal text-fg-muted">
            Minimum {voice ? "transcript confidence" : "OCR confidence"}
          </p>
        </FactTile>
        <FactTile label="AI evaluation">
          Skipped
          <p className="mt-1 text-xs font-normal text-fg-muted">Pipeline halted before grading</p>
        </FactTile>
        <FactTile label="Routed to">
          Faculty review
          <p className="mt-1 text-xs font-normal text-fg-muted">Manual marking queue</p>
        </FactTile>
      </div>

      {/* Held for the question paper: approving or correcting is refused (409), the upload is the next step. */}
      {questions ? null : (
        <div className="mt-6 border-t border-line pt-5">
          <ReviewEditor submission={s} onChanged={onChanged} reviewer={reviewer} onReviewerChange={setReviewer} />
        </div>
      )}

      {canRerun && !rerunLeads && !questions ? (
        <RerunControl
          className="mt-4"
          submission={s}
          onChanged={onChanged}
          reviewer={reviewer}
          onReviewerChange={setReviewer}
        />
      ) : null}

      {states ? (
        <div className="mt-6">
          <PipelineStepper states={states} voice={pending.submission.input_kind === "voice"} />
        </div>
      ) : null}
    </DetailPanel>
  );
}

/**
 * Lead of the review panel when the sheet was held for another reason than low confidence:
 * another paper or another code / set of it, no question of the key answered (usually a key for
 * another paper), or a mostly blank sheet. The re-run control (a key drafted from the right
 * question paper) follows for the first two.
 */
function HoldReason({
  hold,
  reason,
  voice,
  reordered,
  questions,
  staleZero,
  noFlaggedPages,
  canRerun,
  rubricText,
  questionCount,
}: {
  hold: Exclude<ReviewHold, "confidence">;
  reason: string;
  voice: boolean;
  reordered: boolean;
  /** Held for the question paper (review_reason questions_missing). */
  questions: boolean;
  /** The audit trail has an older build's "OCR confidence 0.00" line for this sheet (no answers). */
  staleZero: boolean;
  /** No page is below the threshold now (flagged_pages empty). */
  noFlaggedPages: boolean;
  /** The re-run control follows (false for demo rows: no stored upload). */
  canRerun: boolean;
  rubricText: string;
  questionCount: number | null;
}) {
  const rubric = <strong className="font-semibold text-heading">{rubricText}</strong>;
  // "Re-run it with that paper's question paper below." / "Upload it again with that paper's question paper."
  const redo = (target: string) => (canRerun ? `Re-run it with ${target} below.` : `Upload it again with ${target}.`);
  let lead: ReactNode;
  let next: string;
  let quote = reason;
  if (hold === "no_answers") {
    lead = voice ? (
      <>
        No part of the recording could be matched to a question of {rubric}, so it was not scored and no marks were
        published.
      </>
    ) : (
      <>
        {questionCount === 1 ? (
          <>The only question of {rubric} has no answer</>
        ) : (
          <>
            None of the {questionCount ? `${questionCount} ` : ""}questions of {rubric} has an answer
          </>
        )}{" "}
        on this sheet, although the pages read clearly. It was not scored and no marks were published.
      </>
    );
    next = voice
      ? `The usual cause is a key for another paper. ${redo("the right question paper")} If this key is right, check the transcript further down and approve or correct it.`
      : `The usual cause is a key for another paper: the sheet belongs to a different paper. ${redo("its own question paper")} If this key is right and the student left it blank, approve the transcript further down to score it as not attempted, or type the answers as corrections.`;
    // The lead already says it in full (the server's sentence repeats it; an older row even stored
    // "OCR confidence 0.00 is below the threshold" here, which is not the reason).
    quote = "";
  } else if (hold === "paper") {
    lead = reordered ? (
      <>
        This sheet is the paper of {rubric} printed in another code / set (the same questions under other numbers), so
        it was not scored and no marks were published.
      </>
    ) : (
      <>This sheet does not look like the paper of {rubric}, so it was not scored and no marks were published.</>
    );
    next = reordered
      ? `${redo("the question paper of its code / set")} If the numbering matches this key after all, approve the transcript further down to score it with this key.`
      : `${redo("its own question paper")} If this is the right key, approve the transcript further down to score it with this key anyway.`;
  } else if (questions) {
    lead = `${reviewReasonText("questions_missing")} It was not scored and no marks were published.`;
    // Demo rows have no upload button.
    next = canRerun ? "Upload the question paper so the report can show strong and weak chapters." : "";
    // The lead says it; the server's sentence repeats it.
    quote = "";
  } else {
    lead = "This sheet was held before grading, so no marks were published.";
    next = `Review the transcript below, then approve or correct it to grade, or request a ${voice ? "new recording" : "rescan"}.`;
  }
  return (
    <div className="mt-2 max-w-3xl space-y-2 text-sm leading-relaxed text-fg">
      <p>{lead}</p>
      {quote ? <p className="break-words rounded-tag bg-sunken px-3 py-2 text-heading">{quote}</p> : null}
      {staleZero && !voice ? (
        <p className="text-xs text-fg-muted">
          The audit trail also calls this &ldquo;OCR confidence 0.00&rdquo;: older runs counted a sheet with no answers
          as 0% confident.{noFlaggedPages ? " No page was below the threshold." : ""}
        </p>
      ) : null}
      {next ? <DetailDisclosure summary="Next Step">{next}</DetailDisclosure> : null}
    </div>
  );
}

function RetryControl({ pending, onChanged }: { pending: ResultPending; onChanged: () => void }) {
  const s = pending.submission;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempts = typeof s.attempts === "number" ? s.attempts : 0;
  const max = typeof s.max_attempts === "number" && s.max_attempts > 0 ? s.max_attempts : 3;

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      await retrySubmission(s.id);
      onChanged();
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === "upload_missing"
          ? "The original upload is no longer on disk, so it cannot be re-driven. Upload the sheet again."
          : code === "invalid_state"
            ? "This submission is no longer FAILED. Reload the page."
            : errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnPrimary} onClick={retry} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden strokeWidth={1.75} /> : <RotateCcw className="size-4" aria-hidden strokeWidth={1.75} />}
          {busy ? "Queuing…" : "Try again"}
        </button>
        <Pill className="bg-bad-50 text-bad-600">
          {attempts > max ? `Attempt ${attempts}` : `Attempts ${attempts}/${max}`}
        </Pill>
        {s.last_error_code ? (
          <Pill className="bg-bad-50 font-mono text-bad-600">{s.last_error_code}</Pill>
        ) : null}
      </div>
      <p className="text-xs text-fg-muted">
        Try again runs the sheet once more from the stored upload (and any earlier reading of it).
      </p>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}

function FailedPanel({
  pending,
  states,
  onChanged,
}: {
  pending: ResultPending;
  states: StageState[] | null;
  onChanged: () => void;
}) {
  const s = pending.submission;
  return (
    <DetailPanel id="failed-status" titleId="failed-title" title="Processing Failed" icon={TriangleAlert} tone="warn">
      <div>
        <div className="min-w-0">
          <p className="text-dense text-bad-600">Not graded</p>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fg">
            This sheet could not be read and graded, so no marks were published. Try again, or upload a clearer scan on
            Intake.
          </p>
          <details className="mt-3 text-xs text-fg-muted">
            <summary className="min-h-11 cursor-pointer rounded-tag py-3 font-medium hover:text-heading focus-visible:outline-3 focus-visible:outline-focus">Details</summary>
            <p className="mt-1 whitespace-pre-wrap break-words rounded-tag bg-sunken p-2 font-mono text-heading">
              {s.error_message || pending.detail || "No error message was recorded."}
            </p>
          </details>
          {pending.detail && s.error_message && pending.detail !== s.error_message ? (
            <p className="mt-2 text-sm text-fg-muted">System note: {pending.detail}</p>
          ) : null}
          <RetryControl pending={pending} onChanged={onChanged} />
          {s.is_demo ? null : <RerunControl className="mt-4" submission={s} onChanged={onChanged} />}
        </div>
      </div>
      {states ? (
        <div className="mt-6">
          <PipelineStepper states={states} voice={pending.submission.input_kind === "voice"} />
        </div>
      ) : null}
    </DetailPanel>
  );
}

function ActivePanel({ pending, states }: { pending: ResultPending; states: StageState[] | null }) {
  const s = pending.submission;
  const index = states ? states.indexOf("active") : -1;
  const progress = ((Math.max(index, 0) + 0.5) / PIPELINE_STAGES.length) * 100;
  const stages = s.input_kind === "voice" ? VOICE_PIPELINE_STAGES : PIPELINE_STAGES;
  const stepLabel = s.current_step ? humanizeStep(s.current_step) : stages[Math.max(index, 0)].label;
  return (
    <DetailPanel id="active-status" titleId="active-title" title="Report in Progress" icon={Timer} tone="info">
      <div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2" aria-live="polite">
            <StatusBadge status={pending.status} />
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fg-muted">
            The answer sheet is in the processing pipeline. This page refreshes automatically and shows the report when
            evaluation completes.
          </p>
          {pending.detail ? <p className="mt-1 text-sm text-fg-muted">{pending.detail}</p> : null}
        </div>
      </div>

      <div className="mt-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="text-fg-muted">
            Current step: <span className="font-semibold text-heading">{stepLabel}</span>
          </p>
          <p className="inline-flex items-center gap-2 text-xs text-fg-muted">
            <Loader2 className="size-3.5 text-accent-700 motion-safe:animate-spin" aria-hidden strokeWidth={1.75} />
            Auto-refreshing every 3 s
          </p>
        </div>
        <MeterBar
          percent={progress}
          label="Pipeline progress"
          valueText={`Stage ${Math.max(index, 0) + 1} of ${PIPELINE_STAGES.length}: ${stepLabel}`}
          fillClass="bg-accent-700"
        />
      </div>

      {states ? (
        <div className="mt-5">
          <PipelineStepper states={states} voice={pending.submission.input_kind === "voice"} />
        </div>
      ) : null}
    </DetailPanel>
  );
}

export function ConnectionBanner({ message }: { message: string }) {
  return (
    <Notice tone="warn" className="print:hidden">
      <p>
        <span className="font-semibold">Connection interrupted.</span> {message} Retrying automatically…
      </p>
    </Notice>
  );
}

/** 202 body from GET /api/results/{id}: pending, processing, human review, or failed. */
export function StatusView({ pending, onChanged }: { pending: ResultPending; onChanged?: () => void }) {
  const changed = onChanged ?? (() => window.location.reload());
  const submission = { ...pending.submission, status: pending.status ?? pending.submission.status };
  const log = pendingLog(pending);
  const states = stageStates(submission, log);
  const rubric = useRubric(submission.rubric_id);
  const rubricLabel = rubric ? formatRubricLabel(rubric) : `Rubric ${submission.rubric_id}`;

  return (
    <div className="space-y-3">
      <ReportHeader
        submission={submission}
        rubricLabel={rubricLabel}
        dateLabel={`Submitted ${formatDateTime(submission.created_at)}`}
      />

      {submission.status === "HUMAN_REVIEW_REQUIRED" ? (
        <HumanReviewPanel
          pending={{ ...pending, submission }}
          states={states}
          rubricText={rubricLabel}
          questionCount={rubric?.content?.questions?.length ?? null}
          onChanged={changed}
        />
      ) : submission.status === "FAILED" ? (
        <FailedPanel pending={{ ...pending, submission }} states={states} onChanged={changed} />
      ) : (
        <ActivePanel pending={{ ...pending, submission, status: submission.status }} states={states} />
      )}

      {(submission.status === "HUMAN_REVIEW_REQUIRED" || submission.status === "FAILED") && !submission.is_demo ? (
        <SourcesPanel submission={submission} />
      ) : null}

      <div className="grid grid-cols-1 gap-3 min-[1101px]:grid-cols-5">
        <SubmissionDetailsCard submission={submission} rubricLabel={rubricLabel} className="min-[1101px]:col-span-2" />
        <AuditTrailCard
          log={log}
          className="min-[1101px]:col-span-3 min-[1101px]:self-start"
          emptyText={
            submission.status === "PENDING" || submission.status === "PROCESSING"
              ? "Step-by-step events will appear here as the worker records them."
              : "No detailed processing log was returned for this submission."
          }
        />
      </div>
    </div>
  );
}
