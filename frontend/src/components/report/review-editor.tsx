"use client";

/* eslint-disable @next/next/no-img-element -- page scans come from the FastAPI backend (another origin); next/image adds nothing here. */

import { DetailDisclosure, DetailItems, DetailPanel } from "./analytics/shared";
import { Camera, CheckCircle2, ClipboardCheck, FileImage, History, Loader2, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useOptionalSession } from "@/components/shell/session-context";
import { MathText } from "@/components/tests/math-text";
import { selfReview } from "@/lib/review-api";
import {
  errorCode,
  errorMessage,
  errorStatus,
  getOcrReview,
  pageImageUrl,
  rescanSubmission,
  submitOcrReview,
} from "@/lib/api";
import { formatConfidence } from "@/lib/format";
import type { OcrReviewData, PageRef, Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Notice, btnAmber, btnPrimary, btnSecondary, inputClass } from "./dialog";
import { fmtIST } from "./format";
import { DetailTag as Pill } from "./analytics/shared";
import { UncertainText } from "./uncertain-text";
import { VoiceAnswerPanel, voiceInfoFromSubmission } from "./voice-answer";

type LoadState = { kind: "loading" } | { kind: "ready"; data: OcrReviewData } | { kind: "error"; message: string };

const REVIEW_ERRORS: Record<string, string> = {
  no_transcript: "There is no OCR transcript to approve: type the answers and save them as corrections, or request a rescan.",
  invalid_question: "One of the corrected question numbers is not on the rubric.",
  invalid_state: "This sheet is no longer waiting for review (it may already be grading). Reload the page.",
  input_kind_mismatch: "A voice answer can only be replaced by audio, and a written sheet only by a document.",
};

function reviewError(err: unknown): string {
  const code = errorCode(err);
  return (code && REVIEW_ERRORS[code]) || errorMessage(err);
}

function PagePanel({ id, data }: { id: number; data: OcrReviewData }) {
  const pages: PageRef[] = [...data.pages].sort((a, b) => a.page_number - b.page_number);
  const flagged = new Set(data.flagged_pages);
  const conf = new Map(data.page_confidences.map((p) => [p.page, p.confidence]));
  const firstFlagged = pages.find((p) => flagged.has(p.page_number))?.page_number;
  const [current, setCurrent] = useState<number>(firstFlagged ?? pages[0]?.page_number ?? 1);
  const page = pages.find((p) => p.page_number === current) ?? pages[0];

  if (!page) {
    return (
      <div className="grid h-full min-h-48 place-items-center p-6 text-center text-sm text-fg-muted">
        No page images were stored for this sheet.
      </div>
    );
  }
  const c = conf.get(page.page_number);
  return (
    <div className="min-w-0">
      <ol className="flex flex-wrap gap-1.5" aria-label="Pages">
        {pages.map((p) => {
          const isFlagged = flagged.has(p.page_number);
          const pc = conf.get(p.page_number);
          return (
            <li key={p.page_number}>
              <button
                type="button"
                aria-current={p.page_number === page.page_number ? "page" : undefined}
                onClick={() => setCurrent(p.page_number)}
                className={cn(
                  "min-h-11 sm:min-h-8 rounded-tag border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  p.page_number === page.page_number
                    ? "border-accent-600 bg-accent-50 text-accent-800"
                    : isFlagged
                      ? "border-warn-500/40 bg-warn-50 text-warn-700 hover:bg-warn-50"
                      : "border-line-strong bg-surface text-fg hover:bg-canvas",
                )}
              >
                p. {p.page_number}
                {pc !== undefined ? `, ${formatConfidence(pc)}` : ""}
                {isFlagged ? ", flagged" : ""}
              </button>
            </li>
          );
        })}
      </ol>
      <div
        className={cn(
          "mt-2 overflow-hidden rounded-control border bg-surface",
          flagged.has(page.page_number) ? "border-warn-500" : "border-line",
        )}
      >
        <img
          key={page.page_number}
          src={pageImageUrl(id, page.page_number, "original")}
          alt={`Answer sheet page ${page.page_number}`}
          className="mx-auto max-h-[70vh] w-full object-contain"
        />
      </div>
      <p className={cn("mt-1 text-xs tabular-nums", flagged.has(page.page_number) ? "text-warn-700" : "text-fg-muted")}>
        Page {page.page_number}: legibility {c === undefined ? "not recorded" : formatConfidence(c)} (threshold{" "}
        {Math.round(data.threshold * 100)}%){flagged.has(page.page_number) ? " - below the threshold" : ""}.
      </p>
    </div>
  );
}

/**
 * Faculty OCR review (FR-2.4): page images on the left, the per-question transcript on the right.
 * Approve the transcript as-is, save corrections, or request a rescan; grading follows.
 */
export function ReviewEditor({
  submission,
  onChanged,
  self = false,
}: {
  submission: Submission;
  onChanged: () => void;
  /** Accepted by existing callers; the signed-in session supplies the review identity. */
  reviewer?: string;
  onReviewerChange?: (value: string) => void;
  self?: boolean;
}) {
  const session = useOptionalSession();
  const id = submission.id;
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [edits, setEdits] = useState<Record<number, string>>({});
  const reviewer = session?.name ?? "";
  const [showAllAnswers, setShowAllAnswers] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<null | "approve" | "correct" | "rescan">(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    getOcrReview(id)
      .then((data) => {
        if (!cancelled) setState({ kind: "ready", data });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({
          kind: "error",
          message:
            errorStatus(err) === 404
              ? "The review editor needs GET /api/submissions/{id}/ocr, which this backend does not serve yet."
              : errorMessage(err),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state.kind === "loading") {
    return (
      <DetailPanel title="Check this sheet" icon={ClipboardCheck}><p role="status" className="flex items-center gap-2 py-2 text-sm text-fg-muted">
        <Loader2 className="size-4 animate-spin" aria-hidden strokeWidth={1.75} /> Loading the transcript and page images…
      </p></DetailPanel>
    );
  }
  if (state.kind === "error") return <DetailPanel title="Check this sheet" icon={ClipboardCheck}><Notice tone="warn">{state.message}</Notice></DetailPanel>;

  const data = state.data;
  const answers = [...data.answers].sort((a, b) =>
    Number(b.confidence !== null && b.confidence < data.threshold)
      - Number(a.confidence !== null && a.confidence < data.threshold) || a.question - b.question);
  const changed = answers.filter((a) => edits[a.question] !== undefined && edits[a.question] !== a.answer);
  const flaggedAnswers = answers.filter((a) => (a.confidence !== null && a.confidence < data.threshold)
    || a.uncertain_words.length > 0 || a.source_pages.some((page) => data.flagged_pages.includes(page)));
  const shownAnswers = showAllAnswers || !data.has_transcript ? answers : flaggedAnswers.slice(0, 5);
  const name = reviewer.trim();

  async function submit(action: "approve" | "correct") {
    if (!self && !name) {
      setError("Sign in as faculty to check this sheet.");
      return;
    }
    setBusy(action);
    setError(null);
    try {
      const input = {
        reviewer: name,
        action,
        answers: action === "correct" ? changed.map((a) => ({ question: a.question, answer: edits[a.question] ?? "" })) : [],
        note: note.trim() ? note.trim() : null,
      };
      if (self) await selfReview(id, input);
      else await submitOcrReview(id, input);
      onChanged();
    } catch (err) {
      setError(reviewError(err));
    } finally {
      setBusy(null);
    }
  }

  async function rescan(file: File) {
    setBusy("rescan");
    setError(null);
    setProgress(0);
    try {
      await rescanSubmission(id, file, setProgress);
      onChanged();
    } catch (err) {
      setError(reviewError(err));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  return (
    <DetailPanel title={self ? "Check answers" : "Check this sheet"} icon={ClipboardCheck} description="Compare the flagged answers with the original pages, then confirm or save corrections." bodyClassName="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <span className="text-xs tabular-nums text-fg-muted">Threshold {Math.round(data.threshold * 100)}% (any page below it)</span>
        {data.flagged_pages.length ? (
          <Pill className="whitespace-nowrap bg-warn-50 text-warn-700">{data.flagged_pages.length} flagged pages</Pill>
        ) : null}
        {!data.has_transcript ? (
          <Pill className="bg-bad-50 text-bad-600">No OCR transcript (vision call skipped)</Pill>
        ) : null}
      </div>

      <div className="grid gap-3 min-[701px]:grid-cols-2">
        <DetailPanel title="Original Source" icon={FileImage} className="[&>div:first-child_h3]:text-base">
          {submission.input_kind === "voice" ? (
            <VoiceAnswerPanel submissionId={id} voice={voiceInfoFromSubmission(submission)} isDemo={submission.is_demo} />
          ) : (
            <PagePanel id={id} data={data} />
          )}
        </DetailPanel>

        <DetailPanel title="Answer Corrections" icon={ClipboardCheck} className="[&>div:first-child_h3]:text-base" bodyClassName="space-y-3">
          <p className="text-sm text-fg-muted" aria-live="polite">
            {showAllAnswers || !data.has_transcript ? `Showing all ${answers.length} answers.` : `Showing ${shownAnswers.length} of ${flaggedAnswers.length} flagged answers first.`}
          </p>
          {data.has_transcript && (flaggedAnswers.length < answers.length || answers.length > 5) ? (
            <button type="button" className={btnSecondary} aria-expanded={showAllAnswers} onClick={() => setShowAllAnswers((value) => !value)}>
              {showAllAnswers ? "Show flagged answers" : `View all ${answers.length} answers`}
            </button>
          ) : null}
          {shownAnswers.length === 0 ? (
            <p className="text-sm text-fg-muted">{answers.length ? "No individual answers were flagged. View all answers to check the sheet." : "No rubric questions were returned for this sheet."}</p>
          ) : (
            <ol className="max-h-[70vh] divide-y divide-line-soft overflow-y-auto pr-1">
              <DetailItems>{shownAnswers.map((a) => {
                const value = edits[a.question] ?? a.answer;
                const low = a.confidence !== null && a.confidence < data.threshold;
                return (
                  <li key={a.question} className="py-3 first:pt-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold tabular-nums text-fg-muted">Q{a.question}</span>
                      <span className="text-sm font-medium text-heading">{a.topic}</span>
                      <Pill tone={low ? "warn" : "neutral"}
                        className={cn(
                          "ml-auto rounded-tag px-1.5 py-0.5 text-xs font-medium tabular-nums",
                          low ? "bg-warn-50 text-warn-700" : "bg-sunken text-fg-muted",
                        )}
                      >
                        OCR {formatConfidence(a.confidence)}
                      </Pill>
                      {a.source_pages.length ? <span className="text-xs tabular-nums text-fg-muted">p. {a.source_pages.join(", ")}</span> : null}
                    </div>
                    {a.prompt ? <p className="mt-1 text-xs text-fg-muted"><MathText text={a.prompt} /></p> : null}
                    {a.uncertain_words.length && a.answer ? (
                      <p className="mt-2 whitespace-pre-wrap rounded-tag bg-canvas px-2 py-1.5 text-sm leading-normal text-fg">
                        <UncertainText text={a.answer} words={a.uncertain_words} />
                      </p>
                    ) : null}
                    <label className="mt-2 block">
                      <span className="mb-1 block text-xs font-medium text-fg-muted">Answer to question {a.question}</span>
                      <textarea
                        className={cn(inputClass, "min-h-20", value !== a.answer && "border-accent-700 bg-accent-50")}
                        value={value}
                        disabled={busy !== null}
                        onChange={(e) => setEdits((prev) => ({ ...prev, [a.question]: e.target.value }))}
                        placeholder={data.has_transcript ? "Blank (not attempted)" : "Type the student's answer from the page"}
                      />
                    </label>
                    {value !== a.answer ? (
                      <button
                        type="button"
                        className="mt-1 inline-flex min-h-11 sm:min-h-0 items-center rounded-tag text-xs font-medium text-accent-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                        onClick={() =>
                          setEdits((prev) => {
                            const next = { ...prev };
                            delete next[a.question];
                            return next;
                          })
                        }
                      >
                        Undo correction
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </DetailItems></ol>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            {self ? null : <label className="block">
              <span className="mb-1 block text-xs font-medium text-fg-muted">Reviewer name</span>
              <input className={inputClass} value={reviewer || "Sign in as faculty"} readOnly aria-readonly="true" />
            </label>}
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fg-muted">Note (optional)</span>
              <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </label>
          </div>

          {error ? <Notice tone="error">{error}</Notice> : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btnPrimary}
              disabled={busy !== null || !data.has_transcript || (!self && !name) || changed.length > 0}
              title={
                !data.has_transcript
                  ? "No OCR transcript to approve"
                  : changed.length
                    ? "You have corrections: save them instead"
                    : undefined
              }
              onClick={() => void submit("approve")}
            >
              {busy === "approve" ? <Loader2 className="size-4 animate-spin" aria-hidden strokeWidth={1.75} /> : <CheckCircle2 className="size-4" aria-hidden strokeWidth={1.75} />}
              {submission.status === "COMPLETED" ? "Confirm answers" : "Confirm and grade"}
            </button>
            <button
              type="button"
              className={btnAmber}
              disabled={busy !== null || changed.length === 0 || (!self && !name)}
              onClick={() => void submit("correct")}
            >
              {busy === "correct" ? <Loader2 className="size-4 animate-spin" aria-hidden strokeWidth={1.75} /> : <Save className="size-4" aria-hidden strokeWidth={1.75} />}
              Save corrections &amp; grade{changed.length ? ` (${changed.length})` : ""}
            </button>
            {self ? null : <button type="button" className={btnSecondary} disabled={busy !== null} onClick={() => fileRef.current?.click()}>
              {busy === "rescan" ? <Loader2 className="size-4 animate-spin" aria-hidden strokeWidth={1.75} /> : <Camera className="size-4" aria-hidden strokeWidth={1.75} />}
              {busy === "rescan" && progress !== null ? `Uploading ${progress}%` : "Request rescan"}
            </button>}
            <input
              ref={fileRef}
              type="file"
              accept={
                submission.input_kind === "voice"
                  ? ".mp3,.wav,.m4a,.ogg,audio/*"
                  : ".pdf,.jpg,.jpeg,.png,.webp,.docx,application/pdf,image/jpeg,image/png,image/webp"
              }
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void rescan(file);
              }}
            />
          </div>
          <p className="text-xs text-fg-muted">
            {submission.status === "COMPLETED"
              ? "Confirmation keeps the marks. Corrections create a new report version; the previous marks stay in the history."
              : "Confirm or correct the answers against the original pages to continue grading."}
          </p>
        </DetailPanel>
      </div>

      <DetailPanel title="Review History" icon={History} className="[&>div:first-child_h3]:text-base">
        {data.reviews.length === 0 ? (
          <p className="mt-1 text-sm text-fg-muted">No review actions yet.</p>
        ) : (
          <ul className="mt-1.5 divide-y divide-border-soft text-sm text-fg">
            <DetailItems>{[...data.reviews]
              .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
              .map((r) => (
                <li key={r.id} className="flex flex-wrap gap-x-2">
                  <span className="font-medium text-heading">{r.reviewer}</span>
                  <Pill tone={r.action === "approve" ? "ok" : "info"}>{r.action}</Pill>
                  {r.changed_questions.length ? <span>Q{r.changed_questions.join(", Q")}</span> : null}
                  <span className="text-xs tabular-nums text-fg-muted">{fmtIST(r.created_at)}</span>
                  {r.note ? <DetailDisclosure summary="Reviewer Note">{r.note}</DetailDisclosure> : null}
                </li>
              ))}
          </DetailItems></ul>
        )}
      </DetailPanel>
      {!data.has_transcript ? (
        <Notice tone="warn">
          The sheet was routed to review before any vision call, so there is no OCR transcript to approve.
        </Notice>
      ) : null}
    </DetailPanel>
  );
}
