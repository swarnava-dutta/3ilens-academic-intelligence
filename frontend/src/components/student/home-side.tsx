"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Ban, CalendarDays, Target } from "lucide-react";
import { DeprioritiseList, RankCircle, STEP_LABEL, doneFor, fmt1 } from "@/components/plan/plan-parts";
import { Button, ErrorState, LinkButton, Panel, Skeleton, link, tapTarget } from "@/components/ui";
import { createPractice, practiceSection, PRACTICE_QUESTIONS, type PlanAction } from "@/lib/actions-api";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { AssignedTest, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { accessOf, dueText, isOpen, pct, todayIst } from "./format";
import type { Pending } from "./home-panels";

export type StudentActionState = {
  data: PlanAction[] | null;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
};

function SideWaiting({ pending, text }: { pending: Pending; text: string }) {
  if (pending.loading) {
    return (
      <div aria-hidden className="space-y-2">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }
  return <p className="text-dense text-fg-muted">{pending.note ?? text}</p>;
}

/** The plan's top four priorities, ranked, with a tick once each is done. */
export function PersonalPlanPanel({ result, pending, completed, className }: { result: Result | null; pending: Pending; completed: StudentActionState; className?: string }) {
  const focus = result?.study_plan.focus.slice(0, 4) ?? [];
  const done = result && completed.data !== null ? completed.data.filter((a) => a.submission_id === result.submission.id).length : null;
  return (
    <Panel icon={Target} title="Personal preparation plan" tone="plan" className={className}>
      {!result ? (
        <SideWaiting pending={pending} text="Your ranked plan is built from your first graded test." />
      ) : focus.length ? (
        <ol>
          {focus.map((t, i) => {
            const isDone = doneFor(completed.data ?? undefined, t.chapter ?? t.topic, t.subject, result.submission.id);
            const step = t.action !== "none" ? `${STEP_LABEL[t.action]}: ` : "";
            return (
              <li key={`${t.subject}|${t.topic}`} className="flex items-center gap-2.5 border-b border-line-soft py-2.5 last:border-b-0">
                {completed.data === null ? <Skeleton className="size-6 shrink-0 rounded-full" /> : <RankCircle rank={i + 1} done={isDone} />}
                <span className="min-w-0 text-dense leading-snug">
                  <span className="sr-only">{i + 1}{isDone ? ", done" : ""}: </span>
                  <span className="font-semibold text-heading">
                    {step}
                    {t.topic}
                  </span>
                  <span className="block text-xs text-fg-muted">
                    {pct(t.mastery)} accuracy · {fmt1(t.effort_hours)}h estimate
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-dense text-fg-muted">Every chapter on this paper is at the target. Keep it warm with mixed practice.</p>
      )}
      {result && completed.data === null && completed.error != null ? (
        <ErrorState
          className="mt-2"
          what="Could not load your completed actions."
          onRetry={() => void completed.reload()}
          retrying={completed.loading}
          detail={errorMessage(completed.error)}
        />
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-fg-muted">
        {result ? done !== null ? <span>{plural(done, "action")} completed</span> : (
          <span aria-busy={completed.loading} className="inline-flex items-center">
            <span role="status" className="sr-only">{completed.loading ? "Loading completed actions" : "Completed actions unavailable"}</span>
            <Skeleton className="h-3 w-28" />
          </span>
        ) : null}
        <Link href={routes.student.plan} className={cn(link, tapTarget, "text-xs")}>
          Full plan
        </Link>
        <Link href={`${routes.student.plan}#pending-actions`} className={cn(link, tapTarget, "text-xs")}>
          Pending Actions
        </Link>
      </div>
    </Panel>
  );
}

/** "What to Deprioritize": the chapters that earn the least from more time now. */
export function DeprioritisePanel({ result, pending, className }: { result: Result | null; pending: Pending; className?: string }) {
  return (
    <Panel icon={Ban} title="What to Deprioritize" tone="warn" className={className}>
      {result ? <DeprioritiseList result={result} /> : <SideWaiting pending={pending} text="Shown once your plan is built." />}
    </Panel>
  );
}

/**
 * "Next Milestone": the next open test from the teacher (earliest due first); without one, a
 * 10-question practice checkpoint on the plan's first priority; before any graded test, a new test.
 */
export function MilestonePanel({
  assignments,
  assignment,
  result,
  loading = false,
  error: assignmentError,
  onRetry,
  pending,
  className,
}: {
  assignments: AssignedTest[] | null;
  assignment?: AssignedTest | null;
  result: Result | null;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  pending?: Pending;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [today] = useState(todayIst);
  const next = assignment !== undefined ? assignment : [...(assignments ?? [])].filter(isOpen).sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"))[0];
  const first = result?.study_plan.focus[0] ?? null;
  const studentKey = result?.submission.student_ref ?? "";
  const section = first ? practiceSection(first.subject) : null;

  async function checkpoint() {
    if (!first || !section || !result || busy) return;
    setBusy(true);
    setError(null);
    try {
      const test = await createPractice(
        studentKey,
        { chapter: first.chapter ?? null, subject: first.subject, kind: "reassess", submission_id: result.submission.id },
        section,
      );
      router.push(routes.student.take(test.id));
    } catch (err) {
      setError(`Could not make the checkpoint test. ${errorMessage(err)}`);
      setBusy(false);
    }
  }

  let body;
  if (assignmentError != null) {
    body = <ErrorState what="Could not load your next milestone." onRetry={onRetry} retrying={loading} detail={errorMessage(assignmentError)} />;
  } else if (loading || (!next && !result && pending?.loading)) {
    body = (
      <div aria-busy="true" className="space-y-2">
        <span role="status" className="sr-only">Loading your next milestone</span>
        <Skeleton className="mx-auto h-5 w-40 max-w-full" />
        <Skeleton className="mx-auto h-3 w-56 max-w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  } else if (next) {
    const resume = accessOf(next) === "in_progress";
    body = (
      <>
        <div className="pb-3 text-center">
          <p className="mx-auto max-w-[28ch] text-balance text-base font-bold text-heading">{next.title}</p>
          <p className="mt-0.5 text-dense text-fg">{dueText(next.due_date, today)}</p>
          <p className="mt-0.5 text-xs text-fg-muted">
            From your teacher · <span className="whitespace-nowrap tabular-nums">{plural(next.total, "question")} · {next.duration_min} min</span>
          </p>
        </div>
        <LinkButton href={routes.student.take(next.test_id, next.assignment_id)} variant="primary" className="w-full">
          {resume ? "Resume Test" : "Take Test"}
        </LinkButton>
      </>
    );
  } else if (first && section && studentKey) {
    body = (
      <>
        <div className="pb-3 text-center">
          <p className="text-base font-bold text-heading">Practice Checkpoint</p>
          <p className="mt-0.5 text-dense text-fg">Next: {first.chapter ?? first.topic}</p>
          <p className="mt-0.5 text-xs text-fg-muted">Online practice · {PRACTICE_QUESTIONS} questions</p>
        </div>
        <Button variant="primary" busy={busy} onClick={() => void checkpoint()} className="w-full">
          Take Test
        </Button>
        {error ? (
          <p role="alert" className="mt-2 text-xs text-danger">
            {error}{" "}
            <Link href={routes.student.newTest} className={link}>
              Generate a test
            </Link>
          </p>
        ) : null}
      </>
    );
  } else if (!result && pending?.note) {
    body = (
      <>
        <p className="mb-3 text-dense text-fg-muted">{pending.note}</p>
        <LinkButton href={routes.student.newTest} variant="primary" className="w-full">Take Test</LinkButton>
      </>
    );
  } else {
    body = (
      <>
        <div className="pb-3 text-center">
          <p className="text-base font-bold text-heading">{result ? "Your next test" : "Your first test"}</p>
          <p className="mt-0.5 text-xs text-fg-muted">A full NEET mock or a short practice from past papers</p>
        </div>
        <LinkButton href={routes.student.newTest} variant="primary" className="w-full">
          Take Test
        </LinkButton>
      </>
    );
  }
  return (
    <Panel icon={CalendarDays} title="Next Milestone" tone="info" className={className}>
      {body}
    </Panel>
  );
}
