"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import { RankCircle, doneFor, fmt1 } from "@/components/plan/plan-parts";
import { Button, ErrorState, LinkButton, Panel, Skeleton, link, tapTarget } from "@/components/ui";
import { createPractice, practiceSection, PRACTICE_QUESTIONS, type PlanAction } from "@/lib/actions-api";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { AssignedTest, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LABELS, accessOf, dueText, isOpen, testTitle, todayIst } from "./format";
import type { Pending } from "./home-panels";

export type StudentActionState = {
  data: PlanAction[] | null;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
};

/**
 * The top three priorities in "Up next": the same rows, order and P1-P3 names as the Study Plan and
 * the report (focus_topics), with a tick once each is done, and the one link to the plan.
 */
export function PlanPriorities({ result, pending, completed }: { result: Result | null; pending: Pending; completed: StudentActionState }) {
  if (pending.blocked) return null;
  if (!result) {
    return pending.loading ? (
      <div aria-hidden className="mt-3 space-y-2 border-t border-line-soft pt-3">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    ) : null;
  }
  const focus = result.focus_topics;
  const chapterLevel = focus?.level === "chapter";
  const rows = focus?.rows.slice(0, 3) ?? [];
  return (
    <section aria-labelledby="up-next-priorities" className="mt-3 border-t border-line-soft pt-3">
      <h3 id="up-next-priorities" className="mb-1 text-xs font-bold text-fg-muted">{LABELS.priorities}</h3>
      {rows.length ? (
        <ol>
          {rows.map((row, i) => {
            const isDone = doneFor(completed.data ?? undefined, chapterLevel ? row.topic : null, row.subject, result.submission.id);
            return (
              <li key={`${row.subject}|${row.topic}`} className="flex items-center gap-2.5 border-b border-line-soft py-2 last:border-b-0">
                {completed.data === null ? <Skeleton className="size-6 shrink-0 rounded-full" /> : <RankCircle rank={i + 1} done={isDone} />}
                <span className="min-w-0 text-dense leading-snug">
                  <span className="sr-only">Priority {i + 1}{isDone ? ", done" : ""}: </span>
                  <span className="font-semibold text-heading">
                    <span aria-hidden>P{i + 1} · </span>
                    {row.topic}
                  </span>
                  <span className="block text-xs tabular-nums text-fg-muted">
                    {Math.round(row.mastery)}% now · +{fmt1(row.gain)} marks
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-dense text-fg-muted">Every chapter on this paper is at the target. Keep it warm with mixed practice.</p>
      )}
      {completed.data === null && completed.error != null ? (
        <ErrorState
          className="mt-2"
          what="Could not load your completed actions."
          onRetry={() => void completed.reload()}
          retrying={completed.loading}
          detail={errorMessage(completed.error)}
        />
      ) : null}
      <Link href={routes.student.plan} className={cn(link, tapTarget, "mt-1 text-xs")}>
        Open study plan
      </Link>
    </section>
  );
}

/**
 * "Up next": the next open test from the teacher (earliest due first); without one, a 10-question
 * practice checkpoint on P1; before any graded test, a new test. The rest of the card (what is due,
 * the top priorities) comes in as children.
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
  children,
}: {
  assignments: AssignedTest[] | null;
  assignment?: AssignedTest | null;
  result: Result | null;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  pending?: Pending;
  className?: string;
  children?: ReactNode;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [today] = useState(todayIst);
  const next = assignment !== undefined ? assignment : [...(assignments ?? [])].filter(isOpen).sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"))[0];
  const first = result?.focus_topics?.rows[0] ?? null;
  const chapter = first && result?.focus_topics?.level === "chapter" ? first.topic : null;
  const studentKey = result?.submission.student_ref ?? "";
  const section = first ? practiceSection(first.subject) : null;

  async function checkpoint() {
    if (!first || !section || !result || busy) return;
    setBusy(true);
    setError(null);
    try {
      const test = await createPractice(
        studentKey,
        { chapter, subject: first.subject, kind: "reassess", submission_id: result.submission.id },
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
          <p className="mx-auto max-w-[28ch] text-balance text-base font-bold text-heading">{testTitle(next.title, next.test_id)}</p>
          <p className="mt-0.5 text-dense text-fg">{dueText(next.due_date, today)}</p>
          <p className="mt-0.5 text-xs text-fg-muted">
            From your teacher · <span className="whitespace-nowrap tabular-nums">{plural(next.total, "question")} · {next.duration_min} min</span>
          </p>
        </div>
        <LinkButton href={routes.student.take(next.test_id, next.assignment_id)} variant="primary" className="w-full">
          {resume ? "Resume test" : LABELS.startTest}
        </LinkButton>
      </>
    );
  } else if (first && section && studentKey) {
    body = (
      <>
        <div className="pb-3 text-center">
          <p className="text-base font-bold text-heading">Practice checkpoint</p>
          <p className="mt-0.5 text-dense text-fg">Next: {first.topic}</p>
          <p className="mt-0.5 text-xs text-fg-muted">Online practice · {PRACTICE_QUESTIONS} questions</p>
        </div>
        <Button variant="primary" busy={busy} onClick={() => void checkpoint()} className="w-full">
          {LABELS.startTest}
        </Button>
        {error ? (
          <p role="alert" className="mt-2 text-xs text-danger">
            {error}{" "}
            <Link href={routes.student.newTest} className={link}>
              {LABELS.newTest}
            </Link>
          </p>
        ) : null}
      </>
    );
  } else if (!result && pending?.note) {
    body = (
      <>
        <p className="mb-3 text-dense text-fg-muted">{pending.note}</p>
        <LinkButton href={routes.student.newTest} variant="primary" className="w-full">{LABELS.newTest}</LinkButton>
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
          {LABELS.newTest}
        </LinkButton>
      </>
    );
  }
  return (
    <Panel icon={CalendarDays} title="Up next" tone="info" className={className}>
      {body}
      {children}
    </Panel>
  );
}
