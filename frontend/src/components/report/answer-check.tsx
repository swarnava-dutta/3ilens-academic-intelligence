"use client";

import { ClipboardCheck } from "lucide-react";
import { DetailPanel } from "./analytics/shared";
import { useState } from "react";
import { useOptionalSession } from "@/components/shell/session-context";
import { Button, Field, Input, Notice } from "@/components/ui";
import { errorMessage, submitOcrReview } from "@/lib/api";
import { selfReview } from "@/lib/review-api";
import type { QuestionEvaluation, Submission } from "@/lib/types";
import { openSourcePage } from "./report-events";

/** The raw reading and the option it was marked as, when they differ (a printed "4" is option D). */
function readAs(q: QuestionEvaluation): string | undefined {
  const raw = (q.student_answer ?? "").trim();
  const option = q.selected_option && q.selected_option !== "UNKNOWN" ? q.selected_option : null;
  if (!raw || !option || raw.toUpperCase() === option.toUpperCase()) return undefined;
  return `Read from the sheet as "${raw}", marked as option ${option}. Type the answer as it is printed on the sheet.`;
}

export function AnswerCheck({ q, submission, self, onChanged, defaultOpen = false }: {
  q: QuestionEvaluation;
  submission: Submission;
  self: boolean;
  onChanged?: () => void;
  defaultOpen?: boolean;
}) {
  const user = useOptionalSession();
  const [open, setOpen] = useState(defaultOpen);
  const [answer, setAnswer] = useState(q.student_answer ?? "");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(action: "approve" | "correct") {
    setBusy(true);
    setError(null);
    try {
      const input = { action, answers: [{ question: q.question, answer }], note: `Checked Q${q.question} against the source pages.` };
      if (self) await selfReview(submission.id, input);
      else {
        if (!user?.name) throw new Error("Sign in to record the reviewer's name.");
        await submitOcrReview(submission.id, { ...input, reviewer: user.name });
      }
      setConfirmed(true);
      if (onChanged) onChanged();
      else if (action === "correct") window.location.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  if (confirmed) return <Notice tone="ok">Answer confirmed.</Notice>;
  return (
    <DetailPanel title="Check answers" icon={ClipboardCheck} className="print:hidden [&>div:first-child_h3]:text-base" bodyClassName="space-y-2">
      <Button variant="quiet" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {self ? "Is this what you marked?" : "Check answers"}
      </Button>
      {open ? <div className="space-y-2">
        <p className="text-dense text-fg-muted">Check this answer against the original page before saving.</p>
        {q.source_pages.map((p) => <Button key={p} variant="quiet" size="sm" onClick={() => openSourcePage(p)}>View page {p}</Button>)}
        <Field label={`Your ${self ? "marked" : "corrected"} answer to Q${q.question}`} helper={readAs(q)}>
          <Input value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={busy} maxLength={10000} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button variant={answer.trim() === q.student_answer.trim() ? "primary" : "secondary"} busy={busy} disabled={answer.trim() !== q.student_answer.trim()} onClick={() => void save("approve")}>Confirm</Button>
          <Button variant={answer.trim() !== q.student_answer.trim() ? "primary" : "secondary"} busy={busy} disabled={answer.trim() === q.student_answer.trim()} onClick={() => void save("correct")}>Save correction</Button>
        </div>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Notice tone="info">Corrections create a new report version. {self ? "Your own practice marks are shown at once." : "Review and release the new marks again."}</Notice>
      </div> : null}
    </DetailPanel>
  );
}
