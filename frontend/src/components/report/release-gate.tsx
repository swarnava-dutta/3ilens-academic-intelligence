"use client";

import { DetailTag } from "./analytics/shared";
import { BadgeCheck, Undo2 } from "lucide-react";
import { useCallback, useState } from "react";
import { Checkbox } from "@/components/ui";
import { useOptionalSession } from "@/components/shell/session-context";
import { errorMessage } from "@/lib/api";
import { getReleaseGate, releaseAsStaff, revokeAsStaff } from "@/lib/gated-api";
import type { QuestionEvaluation, ReleaseCheckId, ReleaseInfo, RubricRef, Submission } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { Notice, btnAmber, btnPrimary, btnSecondary, inputClass } from "./dialog";
import { fmtIST } from "./format";
import { DetailPanel as FoldSection } from "./analytics/shared";
import { keyIsDraft, rubricLabel } from "./use-rubric";
import { AnswerCheck } from "./answer-check";

function ReleaseChip({ release, needsCheck, className }: { release: ReleaseInfo; needsCheck: boolean; className?: string }) {
  const released = release.status === "RELEASED";
  return (
    <DetailTag tone={released ? "ok" : "warn"}
      title={
        released
          ? `Released by ${release.reviewed_by ?? "faculty"}${release.reviewed_at ? ` on ${fmtIST(release.reviewed_at)}` : ""}`
          : needsCheck ? "Check the flagged answers before release" : "Awaiting faculty release"
      }
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-medium",
        released ? "bg-ok-50 text-ok-600" : "bg-warn-50 text-warn-700",
        className,
      )}
    >
      {released ? "Released" : needsCheck ? "Needs your check" : "Ready to release"}
    </DetailTag>
  );
}

type Step = "idle" | "confirm-revoke";

/**
 * Academic release gate (V5 "faculty certification"): marks stay PROVISIONAL until a named
 * reviewer approves them. The signed-in teacher confirms each required check before release.
 */
export function ReleaseGateCard({
  submissionId,
  release,
  rubric,
  isDemo,
  onChange,
  submission,
  questions,
  threshold,
  onAnswersChanged,
}: {
  submissionId: number;
  release: ReleaseInfo;
  rubric: RubricRef;
  isDemo: boolean;
  onChange: (release: ReleaseInfo) => void;
  submission: Submission;
  questions: QuestionEvaluation[];
  threshold: number;
  onAnswersChanged: () => void;
}) {
  const [step, setStep] = useState<Step>("idle");
  const session = useOptionalSession();
  const reviewer = session?.name ?? "";
  const gate = useAsync(useCallback(() => getReleaseGate(submissionId), [submissionId]));
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const [confirmations, setConfirmations] = useState<Set<ReleaseCheckId>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAllAnswers, setShowAllAnswers] = useState(false);
  const released = release.status === "RELEASED";
  const unresolved = questions.filter((q) => q.student_answer.trim() && !q.review_confirmed
    && (q.confidence < threshold || q.selected_option === "UNKNOWN"));
  const needsCheck = unresolved.length > 0 || gate.data?.checks.some((check) => check.id === "hard_to_read_checked" && check.required && !check.satisfied) === true;
  const requirementsMet = gate.data?.submission_id === submissionId && !gate.loading && !gate.error
    && unresolved.length === 0 && gate.data.checks.every((check) => !check.required || check.satisfied
      || (check.id !== "hard_to_read_checked" && confirmations.has(check.id)));

  const reset = () => {
    setStep("idle");
    setChecked(false);
    setConfirmations(new Set());
    setError(null);
    setNote("");
  };

  async function submit(kind: "release" | "revoke") {
    const name = reviewer.trim();
    if (!name) {
      setError("Sign in as faculty to check this report.");
      return;
    }
    if (kind === "release" && (!checked || !requirementsMet)) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === "release") {
        const latest = await getReleaseGate(submissionId);
        if (latest.submission_id !== submissionId || latest.checks.some((check) => check.required && !check.satisfied
          && (check.id === "hard_to_read_checked" || !confirmations.has(check.id)))) {
          await gate.reload();
          throw new Error("This report still needs your check. Resolve the checks below before release.");
        }
      }
      const input = { note: note.trim() || null, confirmations: [...confirmations] };
      const next = kind === "release" ? await releaseAsStaff(submissionId, input) : await revokeAsStaff(submissionId, input);
      if (kind === "release" && next.status !== "RELEASED") throw new Error("Release was not confirmed. Reload the report before retrying.");
      onChange({
        status: next?.status === "RELEASED" ? "RELEASED" : "PROVISIONAL",
        reviewed_by: next?.reviewed_by ?? (kind === "release" ? name : null),
        reviewed_at: next?.reviewed_at ?? null,
        note: next?.note ?? null,
      });
      reset();
      void gate.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (session?.role === "admin") return (
    <FoldSection id="release-gate" title={released ? "Released" : "Awaiting faculty release"}
      description="Faculty check and release reports to students." className="print:break-inside-avoid">
      <Notice tone={released ? "ok" : "warn"}>
        <div className="min-w-0 text-sm text-heading">
          {released ? <p>Released by {release.reviewed_by ?? "faculty"}{release.reviewed_at ? ` on ${fmtIST(release.reviewed_at)}` : ""}.</p>
            : <p>Awaiting faculty release. The faculty member must check the answers and approve the marks before the student receives this report.</p>}
          {release.note ? <p className="mt-1 text-xs">Reviewer note: {release.note}</p> : null}
          {isDemo ? <p className="mt-1 text-xs text-fg-muted">Synthetic demo record.</p> : null}
        </div>
      </Notice>
    </FoldSection>
  );

  return (
    <FoldSection
      id="release-gate"
      title="Check & release"
      description="Check the flagged answers against the pages, then release these marks to the student."
      action={<ReleaseChip release={release} needsCheck={needsCheck} />}
      className="print:break-inside-avoid"
    >
      <Notice tone={released ? "ok" : "warn"}>
        <div className="min-w-0">
          {released ? (
            <p className="text-sm text-heading">
              <span className="font-semibold">Released by {release.reviewed_by ?? "faculty"}</span>
              {release.reviewed_at ? ` on ${fmtIST(release.reviewed_at)}` : ""}. Marks against rubric{" "}
              {rubricLabel(rubric)} ({rubric.status}).
              {release.note ? <span className="mt-1 block text-xs">Reviewer note: {release.note}</span> : null}
            </p>
          ) : (
            <p className="text-sm text-heading">
              <span className="font-semibold">{needsCheck ? "Needs your check." : "Ready to release."}</span>{" "}
              {keyIsDraft(rubric)
                ? "The answer key is still a draft: a teacher must review the marks and the key before release."
                : "A teacher must review the marks before release."}{" "}
              Matching the key is not the same as a teacher check.
              {release.note ? <span className="mt-1 block text-xs">Last note: {release.note}</span> : null}
            </p>
          )}
          {isDemo ? (
            <p className="mt-1 text-xs text-fg-muted">Synthetic demo record: release here only demonstrates the gate.</p>
          ) : null}
        </div>
      </Notice>

      <div className="mt-4 print:hidden">
        {released && step === "idle" ? (
            <button type="button" className={btnSecondary} onClick={() => setStep("confirm-revoke")}>
              <Undo2 className="size-4" aria-hidden strokeWidth={1.75} />
              Revoke release
            </button>
        ) : (
          <form
            className="space-y-3 rounded-control border border-line p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(released ? "revoke" : "release");
            }}
          >
            <p className="text-sm font-semibold text-heading">
              {released ? "Revoke the release" : "Check answers and release"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className="mb-1 block text-xs font-medium text-fg-muted">Reviewer name</span>
                <p className="text-sm text-heading">{reviewer || "Sign in as faculty"}</p>
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-fg-muted">Note (optional)</span>
                <input
                  className={inputClass}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={released ? "Reason for revoking" : "Checked against the key"}
                  disabled={busy}
                  maxLength={500}
                />
              </label>
            </div>
            {!released ? (
              <div className="space-y-3 [&_label]:min-h-11 [&_label]:py-3">
                {unresolved.length ? (
                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-heading">Needs your check · {unresolved.length} hard-to-read answers</p>
                    {(showAllAnswers ? unresolved : unresolved.slice(0, 5)).map((q) => (
                      <div key={q.question} className="space-y-2 rounded-control border border-line p-3">
                        <p className="text-sm font-semibold text-heading">Q{q.question} · {q.topic}</p>
                        <p className="text-sm text-fg [overflow-wrap:anywhere]">
                          Read option: <strong>{q.selected_option ?? (q.student_answer || "Blank")}</strong>{" · "}
                          Key: <strong>{q.accepted_options?.length ? q.accepted_options.join(", ") : q.correct_option ?? "See the answer key"}</strong>
                        </p>
                        <AnswerCheck q={q} submission={submission} self={false} defaultOpen onChanged={() => {
                          setConfirmations(new Set());
                          void gate.reload();
                          onAnswersChanged();
                        }} />
                      </div>
                    ))}
                    {unresolved.length > 5 ? <button type="button" className={btnSecondary} aria-expanded={showAllAnswers} onClick={() => setShowAllAnswers((value) => !value)}>
                      {showAllAnswers ? "Show fewer" : `View all ${unresolved.length} answers`}
                    </button> : null}
                  </div>
                ) : null}
                <Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={busy}
                  label="I have reviewed the question-level marks and evidence against the rubric." />
                {gate.loading && !gate.data ? <p role="status" className="text-sm text-fg-muted">Checking release requirements...</p> : null}
                {gate.data?.checks.filter((check) => check.required && !check.satisfied && check.id !== "hard_to_read_checked").map((check) => (
                  <Checkbox key={check.id} label={check.label} description={check.detail} disabled={busy}
                    checked={confirmations.has(check.id)} onChange={(e) => {
                      const ticked = e.target.checked;
                      setConfirmations((previous) => {
                        const next = new Set(previous);
                        if (ticked) next.add(check.id); else next.delete(check.id);
                        return next;
                      });
                    }} />
                ))}
                {needsCheck ? <Notice tone="warn">Confirm or correct each flagged answer above before release.{!unresolved.length ? <button type="button" className={btnSecondary} onClick={onAnswersChanged}>Reload report</button> : null}</Notice> : null}
                {gate.error ? <Notice tone="error">{errorMessage(gate.error)} <button type="button" className={btnSecondary}
                  onClick={() => void gate.reload()}>Retry checks</button></Notice> : null}
              </div>
            ) : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className={released ? btnAmber : btnPrimary}
                disabled={busy || !reviewer.trim() || (!released && (!checked || !requirementsMet))}
              >
                {!busy && !released ? <BadgeCheck className="size-4" aria-hidden strokeWidth={1.75} /> : null}
                {busy ? "Saving…" : released ? "Confirm revoke" : "Release"}
              </button>
              <button type="button" className={btnSecondary} onClick={reset} disabled={busy}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </FoldSection>
  );
}
