"use client";

import { CircleX, FileUp } from "lucide-react";
import { useId, useRef, useState } from "react";
import { NO_AI_KEY_TEXT } from "@/components/rubrics/use-rubric-source";
import { Button, describedBy, useToast, type ButtonVariant } from "@/components/ui";
import { addQuestionPaper, errorCode, errorMessage } from "@/lib/api";
import { addMyQuestionPaper } from "@/lib/me-api";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";

const ACCEPT = ".pdf,.docx,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/webp";

/** Plain text for a failed upload; the file-check details (size, pages, type) are already plain. */
function paperError(err: unknown, student: boolean): string {
  const code = errorCode(err);
  if (code === "not_waiting_for_questions") return "This sheet is no longer waiting for its question paper. Reload the page.";
  if (code === "ai_not_configured") {
    return student ? "Reading the question paper is not available right now. Ask your teacher." : NO_AI_KEY_TEXT;
  }
  if (code === "too_large" || code === "too_many_pages" || code === "unsupported_signature") return errorMessage(err);
  return "Could not add the question paper. Try again.";
}

/** Held because neither the answer key nor the sheet gave the questions: it waits for the question paper. */
export function needsQuestionPaper(s: Pick<Submission, "status" | "review_reason">): boolean {
  return s.status === "HUMAN_REVIEW_REQUIRED" && s.review_reason === "questions_missing";
}

/**
 * "Upload question paper" for a sheet held with review_reason questions_missing: the server reads each
 * question's chapter from the paper and grades the sheet again from its stored reading. `student`
 * sends it through the student relay (only the signed-in student's own sheet).
 */
export function QuestionPaperUpload({
  submissionId,
  student = false,
  onDone,
  variant,
  label,
  className,
}: {
  submissionId: number;
  student?: boolean;
  /** Reload the sheet list or report after the paper was accepted. */
  onDone: () => void;
  variant?: ButtonVariant;
  /** Accessible name when several sheets are listed, e.g. "Upload question paper for Asha". */
  label?: string;
  className?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      await (student ? addMyQuestionPaper : addQuestionPaper)(submissionId, file);
      toast({ tone: "success", message: "Question paper added. Grading again." });
      onDone();
    } catch (err) {
      setError(paperError(err, student));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("flex min-w-0 flex-col items-start gap-1", className)}>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // the same file can be picked again after an error
          void send(file);
        }}
      />
      <Button
        variant={variant}
        icon={FileUp}
        busy={busy}
        aria-label={label}
        aria-describedby={describedBy(`${id}-hint`, error && `${id}-error`)}
        onClick={() => input.current?.click()}
      >
        Upload question paper
      </Button>
      <p id={`${id}-hint`} className="text-xs text-fg-muted" aria-live="polite">
        {busy ? "Uploading the question paper…" : "PDF, Word or a clear photo of the full question paper."}
      </p>
      {error ? (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 text-xs font-medium text-danger">
          <CircleX className="mt-px size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0">{error}</span>
        </p>
      ) : null}
    </div>
  );
}
