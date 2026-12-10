"use client";

import { CircleCheck, CircleX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { fmtDate, todayIst } from "@/components/students/format";
import { Button, field, focusRing, helper, label } from "@/components/ui";
import {
  PRACTICE_QUESTIONS,
  addDays,
  createPlanAction,
  createPractice,
  practiceSection,
  updatePlanAction,
  type PlanAction,
  type PlanActionDraft,
  type PlanActionKind,
} from "@/lib/actions-api";
import { errorMessage } from "@/lib/api";
import { routes } from "@/lib/routes";
import type { FocusTopicRow, StudyPlan } from "@/lib/types";
import { cn } from "@/lib/utils";

export const KIND_LABEL: Record<PlanActionKind, string> = { practice: "Practice", review: "Review", reassess: "Retest" };

/** "Added to plan · practice 11 Dec 2026": what staff see on a priority row the student already has. */
function addedText(kind: PlanActionKind, due: string | null | undefined): string {
  return `Added to plan · ${KIND_LABEL[kind].toLowerCase()}${due ? ` ${fmtDate(due)}` : ""}`;
}

/** "Do it later" suggests a date this many days ahead. */
const LATER_DAYS = 2;
const QUIET_ACTION = "min-h-11 whitespace-nowrap px-0 sm:min-h-9";

/**
 * "Learn the Optics basics behind the 3 you skipped (Q1, Q19, Q24), then redo …" without the
 * bracketed question lists: the row's chips already name those questions.
 */
export function studyText(text: string, chapterLevel = true): string {
  const scoped = chapterLevel ? text : text.replace(/\b(?:that|this) chapter\b/gi, "this subject");
  return scoped
    .replace(/\s*\((?:Q\d+(?:,\s*)?)+(?:,?\s*…)?\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** A priority row as an action: practice (a test on it), or review for a row at 70% or more. */
export function focusRowAction(
  row: FocusTopicRow, chapterLevel: boolean, submissionId: number, rank = 5, plan?: StudyPlan,
): PlanActionDraft {
  const minutes = chapterLevel
    ? [...(plan?.topics ?? []), ...(plan?.focus ?? [])].find((t) => (t.chapter ?? t.topic) === row.topic && t.subject === row.subject)?.minutes
    : null;
  return {
    title: studyText(row.what_to_study, chapterLevel).slice(0, 300),
    chapter: chapterLevel ? row.topic : null,
    subject: row.subject,
    kind: row.action === "review" ? "review" : "practice",
    submission_id: submissionId,
    priority: rank <= 2 ? "high" : rank <= 4 ? "medium" : "low",
    estimate_min: minutes && minutes > 0 ? Math.max(5, Math.min(600, Math.round(minutes))) : row.action === "review" ? 20 : 30,
  };
}

type State =
  | { step: "idle" }
  | { step: "date" }
  | { step: "review" }
  | { step: "busy"; what: "now" | "later" | "done" | "check" }
  | { step: "kept"; due: string | null }
  | { step: "done" };

/**
 * The two choices on a recommended action (journeys S42, S43, D14).
 *
 * Student (`audience="student"`):
 * - Do it now on a practice action keeps it in Pending actions for today, makes a 10-question
 *   practice test on its chapter from past NEET papers and opens it. The action counts as done only
 *   when that test is submitted (the take page gets `?action=<id>`), never on opening it.
 * - Do it now on a review action shows instructions for review outside 3iLens, with a separate
 *   self-reported completion button and a short reassessment.
 * - Do it later asks for a date and an optional reason, and keeps the action in Pending actions;
 *   choosing it again moves the date instead of adding a second item.
 * Given a pending `action` (with an id) it offers Do it now (practice), Mark done and Change date.
 *
 * Staff (`audience="staff"`): one choice, "Add to student's plan", which keeps the action in the
 * student's Pending actions with a date.
 */
export function PlanActionButtons({
  studentKey,
  action,
  audience = "student",
  keptNote = false,
  compact = false,
  className,
}: {
  studentKey: string;
  action: PlanActionDraft | PlanAction;
  audience?: "student" | "staff";
  /** On a recommendation that is already pending: say so above the buttons ("In your pending actions…"). */
  keptNote?: boolean;
  /** Compact staff action for a report's gain line; the date form stays unchanged. */
  compact?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState<PlanAction | null>(null);
  const pending = saved ?? ("id" in action ? action : null);
  const staff = audience === "staff";
  const [today] = useState(todayIst);
  const [state, setState] = useState<State>({ step: "idle" });
  // The action's own date while it is still ahead, else 2 days from today.
  const [due, setDue] = useState(() =>
    pending?.due_date && pending.due_date >= today ? pending.due_date : addDays(today, LATER_DAYS),
  );
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState(action.reason ?? "");
  const ids = useId();
  const section = !staff ? practiceSection(action.subject) : null;
  const busy = state.step === "busy";
  const completed = pending?.status === "done" || state.step === "done";
  const review = action.kind === "review";
  const badDate = !due || due < today;

  function record(status: "pending" | "done", dueDate?: string): Promise<PlanAction> {
    if (pending && !dueDate) return updatePlanAction(pending.id, { status });
    return createPlanAction(studentKey, {
      ...action, priority: action.priority ?? "medium", estimate_min: action.estimate_min ?? (review ? 20 : 30),
      status, due_date: dueDate ?? null, reason: reason.trim() || null,
    });
  }

  async function run(what: "now" | "later" | "done" | "check") {
    if (what === "now" && review) {
      setError(null);
      setState({ step: "review" });
      return;
    }
    setError(null);
    setState({ step: "busy", what });
    try {
      if (what === "later") {
        const saved = await record("pending", due);
        setSaved(saved);
        setState({ step: "kept", due: saved.due_date });
      } else if (what === "now" || what === "check") {
        if (!section) throw new Error(`A question-bank test is not available on ${action.chapter ? "this chapter" : "this subject"}.`);
        const kept = pending ?? await record("pending", today);
        setSaved(kept);
        const test = await createPractice(studentKey, what === "check" ? { ...kept, kind: "reassess" } : kept, section);
        const take = routes.student.take(test.id);
        router.push(`${take}${take.includes("?") ? "&" : "?"}action=${kept.id}`);
      } else {
        setSaved(await record("done"));
        setState({ step: "done" });
      }
    } catch (err) {
      setError(errorMessage(err));
      setState({ step: what === "later" ? "date" : review ? "review" : "idle" });
    }
  }

  if (completed && !staff) {
    return (
      <div className={cn("space-y-2", className)}>
        {state.step === "done" ? (
          <p role="status" className="flex items-center gap-1.5 text-dense text-fg">
            <CircleCheck className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
            Marked done by you. A submitted test can check what you retained.
          </p>
        ) : null}
        {pending?.completion_type !== "evidence" ? (
          <Button variant="quiet" size="sm" className={QUIET_ACTION} busy={busy} disabled={!section} onClick={() => void run("check")}>
            Check it with a 10-question test
          </Button>
        ) : null}
        {!section ? <p className="text-xs text-fg-muted">A question-bank check is not available on this {action.chapter ? "chapter" : "subject"}.</p> : null}
        {error ? <p role="alert" className="text-xs text-fg">{error}</p> : null}
      </div>
    );
  }

  if (state.step === "kept" && !("id" in action)) {
    if (staff && compact) return <p role="status" className={cn("whitespace-nowrap text-xs font-semibold text-ok-600", className)}>{addedText(action.kind, state.due)}</p>;
    return (
      <p role="status" className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-dense text-fg", className)}>
        <span>
          {staff ? "In the student's pending actions" : "In your pending actions"}
          {state.due ? <>, planned for <time dateTime={state.due} className="whitespace-nowrap">{fmtDate(state.due)}</time></> : null}.
        </span>
        {staff ? null : <Button variant="quiet" size="sm" className={QUIET_ACTION} onClick={() => setState({ step: "date" })}>
          Change date
        </Button>}
      </p>
    );
  }

  const dateForm = state.step === "date" || (busy && state.what === "later");
  const note =
    keptNote && pending ? (
      <p className="text-dense text-fg">
        {staff ? "In the student's pending actions" : "In your pending actions"}
        {pending.due_date ? <>, planned for <time dateTime={pending.due_date} className="whitespace-nowrap">{fmtDate(pending.due_date)}</time></> : null}.
      </p>
    ) : null;

  // Staff see that the student already has it; only the student acts on their own pending item.
  if (staff && pending) return compact
    ? <p className={cn("whitespace-nowrap text-xs font-semibold text-ok-600", className)}>{addedText(pending.kind, pending.due_date)}</p>
    : <div className={className}>{note}</div>;

  return (
    <div className={cn("space-y-2", className)}>
      {note}
      {dateForm ? (
        <form
          className="flex min-w-0 flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!badDate && !busy) void run("later");
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-due`} className={label}>
              {staff ? "Plan it for" : "Do it on"}
            </label>
            <input
              id={`${ids}-due`}
              type="date"
              min={today}
              value={due}
              onChange={(e) => setDue(e.target.value)}
              aria-invalid={badDate || undefined}
              aria-describedby={badDate ? `${ids}-due-help` : undefined}
              className={cn(field, "w-auto")}
              disabled={busy}
            />
          </div>
          <div className="flex w-full min-w-0 flex-col gap-1 sm:w-auto">
            <label htmlFor={`${ids}-reason`} className={label}>Why later? (optional)</label>
            <textarea
              id={`${ids}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              rows={2}
              disabled={busy}
              className={cn(field, "h-auto w-full sm:w-64")}
            />
          </div>
          <Button type="submit" size="sm" className="min-h-11 max-w-full whitespace-nowrap sm:min-h-9" busy={busy} disabled={badDate}>
            {pending ? "Save the new date" : staff ? "Add to student's plan" : "Add to pending actions"}
          </Button>
          <Button variant="quiet" size="sm" className={QUIET_ACTION} disabled={busy} onClick={() => setState({ step: "idle" })}>
            Cancel
          </Button>
          {badDate ? (
            <p id={`${ids}-due-help`} className={cn(helper, "w-full")}>
              Pick today or a later date.
            </p>
          ) : null}
        </form>
      ) : staff ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <Button
            variant={compact ? "quiet" : "secondary"}
            size={compact ? "sm" : "md"}
            className={compact ? "min-h-11 whitespace-nowrap px-0 text-xs text-primary sm:h-auto sm:min-h-0" : undefined}
            onClick={() => setState({ step: "date" })}
          >
            Add to student&apos;s plan
          </Button>
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          {section || review || !pending ? (
            <Button
              busy={busy && state.what === "now"}
              disabled={busy && state.what !== "now"}
              onClick={() => void run("now")}
              aria-describedby={section && !review ? `${ids}-now-help` : undefined}
            >
              Do it now
            </Button>
          ) : null}
          {pending ? (
            <Button
              busy={busy && state.what === "done"}
              disabled={busy && state.what !== "done"}
              onClick={() => void run("done")}
              aria-describedby={section ? `${ids}-done-help` : undefined}
            >
              {review ? "Mark review done" : action.kind === "practice" ? "I practised elsewhere" : "Mark done"}
            </Button>
          ) : null}
          <Button variant="quiet" size="sm" className={QUIET_ACTION} disabled={busy} onClick={() => setState({ step: "date" })}>
            {pending ? "Change date" : "Do it later"}
          </Button>
          {section && !review ? (
            <span id={`${ids}-now-help`} className="sr-only">
              Starts a {PRACTICE_QUESTIONS}-question test from past NEET papers on {action.chapter ? "this chapter" : "this subject"}: {action.chapter ?? section}.
            </span>
          ) : null}
          {section && pending ? (
            <span id={`${ids}-done-help`} className="sr-only">
              This records {review ? "review" : "practice"} done elsewhere as self-reported. Only a submitted test counts as assessed practice.
            </span>
          ) : null}
        </div>
      )}
      {!staff && review && (state.step === "review" || pending) && !dateForm ? (
        <div className="space-y-2">
          <details open={state.step === "review"}>
            <summary className={cn("min-h-11 cursor-pointer rounded-control py-3 text-xs font-medium text-heading sm:min-h-0 sm:py-0", focusRing)}>
              How to review
            </summary>
            <p className="mt-1 text-dense text-fg">
              Review this {action.chapter ? "chapter" : "subject"} in your coaching notes or class sheet (outside 3iLens).
              {" "}When you are done, mark it done here; a 10-question check afterwards shows whether it stuck.
            </p>
            <p className="mt-1 text-xs text-fg-muted">Marking review done is self-reported; it does not verify mastery.</p>
          </details>
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            {!pending ? <Button busy={busy && state.what === "done"} disabled={busy && state.what !== "done"} onClick={() => void run("done")}>Mark review done</Button> : null}
            <Button variant="quiet" size="sm" className={QUIET_ACTION} busy={busy && state.what === "check"} disabled={!section || (busy && state.what !== "check")} onClick={() => void run("check")}>Take a 10-question check</Button>
          </div>
          {!section ? <p className="text-xs text-fg-muted">A question-bank check is not available on this {action.chapter ? "chapter" : "subject"}.</p> : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-fg">
          <CircleX className="mt-px size-4 shrink-0 text-danger" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0 break-words">{error}</span>
        </p>
      ) : null}
    </div>
  );
}
