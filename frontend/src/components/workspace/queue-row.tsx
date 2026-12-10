"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { CircleX, FileDown, FileText, Loader2, Mic, MoreHorizontal, RotateCcw, TriangleAlert } from "lucide-react";
import { useOcrThreshold } from "@/components/app-shell";
import { QuestionPaperUpload, needsQuestionPaper } from "@/components/report/question-paper-upload";
import { UrgencyBadge } from "@/components/shared/urgency-badge";
import { reviewReasonText } from "@/components/student/format";
import { btn, Menu, nameLink, Tag } from "@/components/ui";
import { reportPdfUrl } from "@/lib/api";
import { formatConfidence, formatDateTime } from "@/lib/format";
import type { Submission } from "@/lib/types";
import { cn, reviewHold } from "@/lib/utils";
import { codeLabel } from "./intake/codes";
import { formatClock, formatUploaded, hasAnswersToConfirm, sheetStage, shortHash, toUtcIso } from "./format";
import { staffReportHref } from "./review-panel";
import { SheetStateTag } from "./sheet-state";

/** The last column holds the row's actions; its header is for screen readers only. */
export const QUEUE_COLUMNS = ["Student", "Paper / evidence", "Status", "Score", "Uploaded", "Actions"];
/** Columns hidden on phones (the paper moves under the student name; score and status to the line below). */
export const DESKTOP_ONLY = new Set(["Paper / evidence", "Status", "Score", "Uploaded"]);
/** Kept for callers; no column waits for 1536 px any more. */
export const WIDE_ONLY = new Set<string>();
/** Shown from 1280 px; below that the upload time sits under the file name. */
export const XL_ONLY = new Set(["Uploaded"]);
/** Right-aligned (numeric) columns. */
export const NUMERIC_COLUMNS = new Set(["Score"]);
const DESKTOP_CELL = "hidden md:table-cell";
const XL_CELL = "hidden xl:table-cell";

const CELL = "px-3 py-2.5 align-top text-dense text-heading";

function pagesLabel(pages: number[]): string {
  return pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.join(", ")}`;
}

export interface RowAction {
  busy: boolean;
  error: string | null;
}

export function QueueRow({
  submission: s,
  paper,
  now,
  action,
  onRetry,
  onChanged,
  showStatus = true,
}: {
  submission: Submission;
  /** The paper's name (the answer key it was graded with); null while unknown. */
  paper: string | null;
  now: number | null;
  action: RowAction | undefined;
  onRetry: (submission: Submission) => void;
  /** Reload the queue (after the question paper was added to a held sheet). */
  onChanged: () => void;
  /**
   * False when every row in view has the same state: the Status column is left out and the panel
   * says the state once.
   */
  showStatus?: boolean;
}) {
  const staff = useStaffRoutes();
  const threshold = useOcrThreshold();
  const gate = Math.round(threshold * 100);
  const review = s.status === "HUMAN_REVIEW_REQUIRED";
  const failed = s.status === "FAILED";
  const active = s.status === "PENDING" || s.status === "PROCESSING";
  const completed = s.status === "COMPLETED";
  const released = s.release_status === "RELEASED";
  const answersToConfirm = hasAnswersToConfirm(s);
  const reportAction = released ? "Open report" : answersToConfirm ? "Check answers" : "Release";
  const flagged = review || failed;

  const uploaded = formatUploaded(s.created_at, now);
  const exact = formatDateTime(toUtcIso(s.created_at));
  // The plain label of the real stage ("Reading the pages"); no progress bar without a page count.
  const stage = active ? sheetStage(s).stage : null;
  const pct =
    typeof s.percentage === "number"
      ? Math.round(s.percentage)
      : completed && s.total_score !== null && s.total_marks > 0
        ? Math.round((s.total_score / s.total_marks) * 100)
        : null;
  const attempts = s.attempts ?? 0;
  const maxAttempts = s.max_attempts || 3;
  const retrying = /retrying/i.test(s.current_step ?? "");
  // Only while a sheet is failing or being retried: a completed re-evaluation also counts as a run.
  const showAttempts = !completed && (attempts > 1 || retrying || (failed && attempts > 0));
  // After an operator Retry the counter keeps going past max_attempts: show "attempt N" then.
  const attemptsLabel = attempts > maxAttempts ? `Attempt ${attempts}` : `Attempt ${attempts} of ${maxAttempts}`;
  const flaggedPages = s.flagged_pages ?? [];
  const hold = review ? reviewHold(s, threshold) : null;
  const languages = (s.language_hints ?? []).filter((l) => l !== "en");
  const isVoice = s.input_kind === "voice";
  const duration = isVoice ? formatClock(s.audio_seconds) : null;
  const voiceText = isVoice
    ? `Voice${duration ? ` ${duration}` : ""}${s.voice_question ? `, Q${s.voice_question}` : ""}`
    : null;
  const fileFacts = [
    paper ? s.original_filename : null,
    voiceText,
    s.page_count ? `${s.page_count} ${s.page_count === 1 ? "page" : "pages"}` : null,
    languages.length ? (s.language_hints ?? []).join(" and ").toUpperCase() : null,
  ].filter(Boolean);
  const reportHref = staffReportHref(staff, s.id);
  const studentIdentity = `#${s.id}${s.student_ref && s.student_ref !== s.student_name ? `, ${s.student_ref}` : ""}`;
  const fileTitle = s.file_sha256 ? `${s.original_filename}\nSHA-256 ${shortHash(s.file_sha256, 12)}` : s.original_filename;
  const confirmCount = s.low_confidence_answers ?? 0;
  const confirmTitle = `${confirmCount} ${confirmCount === 1 ? "answer needs" : "answers need"} confirmation before you release the report.`;

  // Phones show the score on the line under the name, so the student column keeps its width.
  const score = completed && s.total_score !== null ? (
    <span className="tabular-nums">
      <span className="text-sm font-semibold text-heading">
        {Number.isInteger(s.total_score) ? s.total_score : s.total_score.toFixed(1)}
      </span>
      <span className="text-xs text-fg-muted">/{s.total_marks}</span>
      {pct !== null ? <span className="ml-1.5 hidden text-xs text-fg-muted sm:inline">{pct}%</span> : null}
    </span>
  ) : null;

  return (
    <>
      <tr
        className={cn(
          "transition-colors duration-150 ease-out",
          flagged ? "" : "border-b border-border-soft last:border-b-0 hover:bg-canvas max-md:border-b-0",
        )}
      >
        <td className={cn(CELL, "w-full max-w-0 pl-4 md:w-auto md:max-w-[20rem]")}>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Link href={reportHref} className={cn(nameLink, "line-clamp-2 min-w-0 max-w-full break-words text-sm max-[700px]:min-h-11 max-sm:w-full")} title={`${s.student_name} (${studentIdentity})`}>
              {s.student_name}
            </Link>
            {s.is_demo ? <Tag title="Sample row made for the demo; it was not read or graded">Sample</Tag> : null}
          </div>
          <div className="mt-0.5 truncate text-xs tabular-nums text-fg-muted max-md:hidden" title={studentIdentity}>
            {studentIdentity}
          </div>
          <div className="mt-0.5 truncate text-xs text-fg-muted md:hidden" title={paper ?? fileTitle}>
            {paper ?? s.original_filename}
          </div>
          {stage ? <p className="mt-1 text-xs text-fg-muted md:hidden">{stage}</p> : null}
        </td>

        <td className={cn(CELL, "max-w-[16rem]", DESKTOP_CELL)}>
          <span className="block truncate text-heading" title={paper ?? fileTitle}>
            {paper ?? s.original_filename}
          </span>
          <span className="mt-0.5 block text-xs text-fg-muted [overflow-wrap:anywhere]" title={paper ? fileTitle : undefined}>
            {fileFacts.join(" · ")}
            <span className="xl:hidden" title={exact}>
              {fileFacts.length ? " · " : ""}
              {uploaded}
            </span>
          </span>
        </td>

        {showStatus ? (
          <td className={cn(CELL, DESKTOP_CELL)}>
            <div className="flex flex-wrap items-center gap-2">
              {answersToConfirm
                ? <Tag tone="warn" icon={TriangleAlert} title={confirmTitle} className="shrink-0 whitespace-nowrap">Needs your check</Tag>
                : <SheetStateTag submission={s} />}
              {stage ? (
                <span className="w-full max-w-[12rem] text-xs text-fg-muted" title={s.current_step}>
                  {stage}
                </span>
              ) : null}
              {showAttempts ? (
                <span className="w-full text-xs text-fg-muted" title="Short failures are retried with a growing wait, then stopped">
                  {attemptsLabel}
                </span>
              ) : null}
            </div>
          </td>
        ) : null}

        <td className={cn(CELL, "w-px whitespace-nowrap text-right", DESKTOP_CELL)}>
          {score ? (
            <div className="flex flex-col items-end gap-1">
              {score}
              {/* An incomplete attempt (under half answered) gets no risk band: too little was answered. */}
              {s.partial_attempt ? <Tag>Incomplete attempt</Tag> : <UrgencyBadge urgency={s.urgency} size="sm" />}
            </div>
          ) : (
            <span className="text-fg-muted" aria-label="No score yet">
              –
            </span>
          )}
        </td>

        <td className={cn(CELL, "whitespace-nowrap text-fg-muted", XL_CELL)} title={exact}>
          {uploaded}
        </td>

        <td className={cn(CELL, "w-px whitespace-nowrap pr-4 text-right")}>
          <div className="inline-flex items-center justify-end gap-1">
            {completed ? (
              <>
                <Link href={reportHref} className={cn(btn.secondary, "px-2 text-xs max-[700px]:h-11!")} aria-label={`${reportAction} for ${s.student_name}`}>
                  {reportAction}
                </Link>
                <Menu
                  label={null}
                  icon={MoreHorizontal}
                  chevron={false}
                  srLabel={`More actions for ${s.student_name}`}
                  align="end"
                  size="sm"
                  buttonClassName={cn(btn.secondary, "size-11 px-0 sm:size-9 max-[700px]:size-11!")}
                  items={[
                    { label: reportAction, icon: FileText, href: reportHref },
                    { label: "Download PDF", icon: FileDown, href: reportPdfUrl(s.id), download: true },
                  ]}
                />
              </>
            ) : failed ? (
              <button
                type="button"
                onClick={() => onRetry(s)}
                disabled={action?.busy}
                className={cn(btn.secondary, "max-[700px]:h-11!")}
                aria-label={`Retry processing for ${s.student_name}`}
              >
                {action?.busy ? (
                  <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />
                ) : (
                  <RotateCcw className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                )}
                Retry
              </button>
            ) : review ? (
              <Link href={reportHref} className={cn(btn.secondary, "px-2 text-xs max-[700px]:h-11!")} aria-label={`Check answers for ${s.student_name}`}>
                Check answers
              </Link>
            ) : (
              <Link href={reportHref} className={cn(btn.quiet, "px-2 max-[700px]:h-11!")} aria-label={`Details for ${s.student_name}`}>
                Details
              </Link>
            )}
          </div>
        </td>
      </tr>

      <tr className={cn("md:hidden", !flagged && "border-b border-border-soft last:border-b-0")}>
        <td colSpan={2} className="px-4 pt-0 pb-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {score}
            {answersToConfirm
              ? <Tag tone="warn" icon={TriangleAlert} title={confirmTitle} className="shrink-0 whitespace-nowrap">Needs your check</Tag>
              : showStatus ? <SheetStateTag submission={s} /> : null}
            {isVoice ? <Tag icon={Mic} title={voiceText ?? undefined} className="max-w-full">{voiceText}</Tag> : null}
            {completed ? (s.partial_attempt ? <Tag>Incomplete attempt</Tag> : <UrgencyBadge urgency={s.urgency} size="sm" />) : null}
          </div>
        </td>
      </tr>

      {flagged ? (
        <tr className="border-b border-border-soft last:border-b-0">
          <td colSpan={QUEUE_COLUMNS.length - (showStatus ? 0 : 1)} className="px-4 pt-0 pb-3">
            <div className={cn("flex items-start gap-2 rounded-control border-l-[3px] px-3 py-2 text-dense", review ? "border-l-notice-warn bg-warning-soft/60" : "border-l-danger bg-danger-soft")}>
              {review ? (
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
              ) : (
                <CircleX className="mt-0.5 size-4 shrink-0 text-danger" strokeWidth={1.75} aria-hidden />
              )}
              <div className="min-w-0 [overflow-wrap:anywhere]">
                {review && needsQuestionPaper(s) ? (
                  <div className="text-heading">
                    <p>
                      <span className="font-medium">{reviewReasonText(s.review_reason)}</span>{" "}
                      <span className="text-fg-muted">Not graded yet.{s.is_demo ? "" : " Upload the question paper so the report can show strong and weak chapters."}</span>
                    </p>
                    {s.is_demo ? null : <QuestionPaperUpload submissionId={s.id} onDone={onChanged} label={`Upload question paper for ${s.student_name}`} className="mt-2" />}
                  </div>
                ) : review && hold === "no_answers" ? (
                  <p className="text-heading">
                    <span className="font-medium">No answer matched the key, so the sheet was not graded.</span>{" "}
                    <span className="text-fg-muted">
                      {isVoice
                        ? "No part of the recording matched a question of the key."
                        : "The pages read clearly, but none of the key's questions has an answer."}{" "}
                      The usual cause is a key for another paper: open the sheet to re-run it with its own question
                      paper.
                    </span>
                  </p>
                ) : review && hold !== "confidence" ? (
                  <p className="text-heading">
                    <span className="font-medium">
                      {hold === "paper"
                        ? s.review_reason === "paper_reordered"
                          ? "Another code or set: "
                          : s.review_reason === "paper_mismatch"
                            ? "Different paper: "
                            : "Paper check: "
                        : ""}
                      {s.error_message}
                    </span>{" "}
                    <span className="text-fg-muted">
                      {hold === "paper"
                        ? "Held for your review and not scored. Open the sheet to re-run it with its own question paper, or approve it."
                        : "Open the sheet to check the transcript or upload a clearer scan."}
                    </span>
                  </p>
                ) : review ? (
                  <p className="text-heading">
                    <span className="font-medium">
                      Read at {formatConfidence(s.ocr_confidence)}
                      {flaggedPages.length ? `, with ${pagesLabel(flaggedPages)} below ${gate}%` : `, below ${gate}%`}, so
                      it was not graded.
                    </span>{" "}
                    <span className="text-fg-muted">Open the sheet to correct the transcript or upload a clearer scan.</span>
                  </p>
                ) : (
                  <>
                    <p className="text-heading" title={s.last_error_code ?? undefined}>
                      <span className="font-medium">
                        Could not be processed
                        {attempts > 0
                          ? ` after ${attempts > maxAttempts ? `${attempts} attempts` : `${attempts} of ${maxAttempts} attempts`}`
                          : ""}
                        :
                      </span>{" "}
                      <span className="break-words">{s.error_message || "no score was recorded."}</span>
                    </p>
                    {action?.error ? (
                      <p className="mt-0.5 font-medium text-danger" role="alert">
                        Retry not started: {action.error}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-fg-muted">
                        Other sheets were not affected. Retry runs this sheet again from the stored upload.
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** "upload_missing" -> readable reason for a refused retry. */
export function retryErrorText(code: string | null, message: string): string {
  if (code === "upload_missing") return "the original upload is no longer stored. Upload the sheet again.";
  if (code === "invalid_state") return "only failed sheets can be retried (it may already be running).";
  if (code) return `${codeLabel(code)}: ${message}`;
  return message;
}
