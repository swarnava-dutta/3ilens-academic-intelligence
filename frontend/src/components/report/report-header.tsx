"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Printer, RefreshCcw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { StatusBadge } from "@/components/status-badge";
import {
  errorCode,
  errorMessage,
  getResultVersions,
  reevaluateSubmission,
} from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { Result, ResultVersion, RubricContent, Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { tag } from "@/components/ui";
import { Modal, Notice, btnPrimary, btnSecondary } from "./dialog";
import { KeyDraftFields, questionRefs, useKeyDraft } from "./key-draft";
import { rubricLabel } from "./use-rubric";

function BackToWorkspace({ className }: { className?: string }) {
  const staff = useStaffRoutes();
  return (
    <Link
      href={staff.intake()}
      className={
        className ??
        "inline-flex items-center gap-1.5 rounded-tag text-dense font-medium text-accent-600 underline-offset-2 transition-colors duration-150 hover:text-accent-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus print:hidden"
      }
    >
      <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
      Back to Intake
    </Link>
  );
}

/** Report metadata as a definition list under the title row. */
function MetaList({ items }: { items: { term: string; value: ReactNode; mono?: boolean; title?: string }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t border-line pt-3">
      {items.map((it) => (
        <div key={it.term} className="min-w-0 max-w-full">
          <dt className="text-xs text-fg-muted">{it.term}</dt>
          <dd title={it.title} className={cn("truncate text-sm text-fg", it.mono && "font-mono text-dense")}>
            {it.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const quietTag = tag("neutral");

/** Header used by the status views (pending, processing, review, failed). */
export function ReportHeader({
  submission,
  rubricLabel: label,
  dateLabel,
  showPrint = false,
}: {
  submission: Submission;
  rubricLabel: string;
  dateLabel: string;
  showPrint?: boolean;
}) {
  return (
    <header className="space-y-3">
      <div>
        <BackToWorkspace />
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="break-words text-title text-heading">{submission.student_name || "Unnamed student"}</h1>
            <p className="mt-1 text-sm text-fg-muted">Student report</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {submission.is_demo ? <span className={quietTag}>Sample record</span> : null}
            <StatusBadge status={submission.status} />
            {showPrint ? (
              <button type="button" onClick={() => window.print()} className={cn(btnSecondary, "print:hidden")}>
                <Printer className="size-4" strokeWidth={1.75} aria-hidden />
                Print
              </button>
            ) : null}
          </div>
        </div>
      </div>
      <MetaList
        items={[
          { term: "Rubric", value: label },
          {
            term: "Source file",
            value: submission.original_filename || "Unknown file",
            mono: true,
            title: submission.original_filename,
          },
          { term: "Date", value: dateLabel },
          { term: "Submission", value: submission.id, mono: true },
        ]}
      />
    </header>
  );
}

/** Question numbers of a drafted key that the current result does not have, and vice versa. */
function questionDiff(content: RubricContent | null, result: Result): { added: number[]; removed: number[] } {
  if (!content) return { added: [], removed: [] };
  const next = new Set((content.questions ?? []).map((q) => q.question));
  const now = new Set(result.question_evaluations.map((q) => q.question));
  return {
    added: [...next].filter((n) => !now.has(n)).sort((a, b) => a - b),
    removed: [...now].filter((n) => !next.has(n)).sort((a, b) => a - b),
  };
}

function regradeError(err: unknown): string {
  const code = errorCode(err);
  if (code === "ai_not_configured") {
    return "Re-grading this sheet needs the grading service, which is not set up on the server. See Integrations.";
  }
  if (code === "invalid_rubric") return `The drafted key cannot be used: ${errorMessage(err)}`;
  if (code === "invalid_state") return "This sheet is no longer completed (it may already be re-grading). Reload the page.";
  return errorMessage(err);
}

/**
 * Re-grade a completed sheet from its stored transcript (no new OCR call): with the same key, or
 * with a key drafted on the fly from the right question paper (+ an optional answer-key file).
 * The drafted key goes inline with the re-grade (POST /reevaluate {rubric}); the API stores it as
 * this sheet's own snapshot, like the one an upload creates. Nothing is picked from a list.
 */
export function RegradeDialog({
  open,
  onClose,
  result,
  onQueued,
}: {
  open: boolean;
  onClose: () => void;
  result: Result;
  onQueued: () => void;
}) {
  const key = useKeyDraft();
  const [busy, setBusy] = useState<"new" | "same" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isDemo = result.submission.is_demo;
  const drafted = key.draft?.draft ?? null;
  const diff = questionDiff(drafted, result);
  const locked = busy !== null || key.drafting;

  async function submit(withDraft: boolean) {
    if (withDraft && !drafted) return;
    setBusy(withDraft ? "new" : "same");
    setError(null);
    try {
      // One call: the API validates a drafted key, stores it as this sheet's snapshot and re-grades.
      await reevaluateSubmission(result.submission.id, withDraft && drafted ? { rubric: drafted } : { rubric_id: null });
      onClose();
      onQueued();
    } catch (err) {
      setError(regradeError(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Re-grade this sheet"
      description={`${result.submission.student_name}, graded with ${rubricLabel(result.rubric)}`}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy !== null}>
            Cancel
          </button>
          <button type="button" className={btnSecondary} onClick={() => void submit(false)} disabled={locked}>
            <RefreshCcw className={cn("size-4", busy === "same" && "animate-spin")} aria-hidden strokeWidth={1.75} />
            {busy === "same" ? "Queuing…" : "Re-grade with the same key"}
          </button>
          <button type="button" className={btnPrimary} onClick={() => void submit(true)} disabled={locked || !drafted}>
            <RefreshCcw className={cn("size-4", busy === "new" && "animate-spin")} aria-hidden strokeWidth={1.75} />
            {busy === "new" ? "Queuing…" : "Re-grade with this key"}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-fg-muted">
          To grade with another key, upload this sheet&apos;s question paper, and its answer key when the paper has none
          printed. The key is drafted from them and used for this sheet only.
        </p>
        <KeyDraftFields state={key} disabled={busy !== null} />
        {diff.added.length || diff.removed.length ? (
          <Notice tone="warn">
            Question numbers differ from this sheet:
            {diff.added.length ? ` ${questionRefs(diff.added)} not on the stored transcript (graded as not attempted).` : ""}
            {diff.removed.length ? ` ${questionRefs(diff.removed)} dropped.` : ""}
          </Notice>
        ) : null}
        <Notice tone="info">
          The stored transcript is reused: no new vision/OCR call.{" "}
          {isDemo
            ? "This synthetic row is re-graded locally without an AI call."
            : "One live grading call is made (counted in the cost log)."}{" "}
          The current result is archived as a superseded version; the page shows progress until the new result is ready.
        </Notice>
        {error ? <Notice tone="error">{error}</Notice> : null}
      </div>
    </Modal>
  );
}

/** Stored evaluations, newest first. Picking one opens ?version=N; the current one drops the param. */
export function VersionSelect({ submissionId, viewing }: { submissionId: number; viewing?: number }) {
  const staff = useStaffRoutes();
  const router = useRouter();
  const [versions, setVersions] = useState<ResultVersion[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    getResultVersions(submissionId)
      .then((list) => {
        if (!cancelled) setVersions(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setVersions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [submissionId]);

  if (!versions || versions.length < 2) return null;
  const current = versions.find((v) => v.current)?.version;
  return (
    <div className="print:hidden">
      <dt>
        <label htmlFor="report-version" className="text-xs text-fg-muted">
          Version
        </label>
      </dt>
      <dd>
        <select
          id="report-version"
        value={viewing ?? current}
        onChange={(e) => {
          const v = Number(e.target.value);
          router.push(staff.report(submissionId, { version: v === current ? null : v }));
        }}
          className="h-8 max-w-full rounded-control border border-line-strong bg-surface px-2 text-sm tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {[...versions].reverse().map((v) => (
            <option key={v.version} value={v.version}>
              v{v.version}, {v.total_score}/{v.total_marks}, {formatDateTime(v.created_at)}
              {v.current ? " (current)" : ""}
            </option>
          ))}
        </select>
      </dd>
    </div>
  );
}
