"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarClock, CalendarDays } from "lucide-react";
import { PendingDue } from "@/components/plan/pending-due";
import { actionMeta, bucketOf, overbookedDays, type PendingBucket } from "@/components/report/pending-actions";
import { ErrorState, LinkButton, Panel, Skeleton, Tag, link, tapTarget, type Tone } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { AssignedTest } from "@/lib/types";
import { cn } from "@/lib/utils";
import { accessOf, dueBucket, dueText, fmtDate, isOpen, todayIst } from "./format";
import type { StudentActionState } from "./home-side";

type Loaded<T> = { data: T | null; error: unknown; loading: boolean; reload: () => void };

const BUCKET_LABEL: Record<PendingBucket, string> = { overdue: "Overdue", today: "Today", upcoming: "Upcoming" };
/** Neutral pills: a date is information, never an alarm (journey S44). */
const BUCKET_TONE: Record<PendingBucket, Tone> = { overdue: "neutral", today: "info", upcoming: "neutral" };

/** The dashboard's shared pending actions, with the same content as PendingDue. */
function SharedPendingDue({ actions, limit = 3, className }: { actions: StudentActionState; limit?: number; className?: string }) {
  const { data, error, loading, reload } = actions;
  const [today] = useState(todayIst);

  if (!data && loading) {
    return (
      <div aria-busy="true" className={cn("grid gap-2.5", className)}>
        <span role="status" className="sr-only">
          Loading what is due
        </span>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (!data) {
    return (
      <ErrorState
        className={className}
        what="Could not load your pending actions."
        onRetry={() => void reload()}
        retrying={loading}
        detail={errorMessage(error)}
      />
    );
  }
  if (!data.length) {
    return (
      <div className={className}>
        <p className="text-dense font-semibold text-heading">No pending actions.</p>
        <p className="mt-0.5 text-xs text-fg-muted">Choose Do it later on a priority to plan it for a day.</p>
      </div>
    );
  }
  const shown = data.slice(0, limit);
  const more = data.length - shown.length;
  return (
    <div className={cn("grid min-w-0 gap-2.5", className)}>
      <ul className="divide-y divide-line-soft">
        {shown.map((a) => (
          <li key={a.id} className="py-2.5 first:pt-0 last:pb-0">
            <Tag icon={CalendarDays} tone={BUCKET_TONE[bucketOf(a, today)]}>{BUCKET_LABEL[bucketOf(a, today)]}</Tag>
            <p className="mt-1 line-clamp-2 text-dense font-semibold leading-snug text-heading" title={a.title}>{a.title}</p>
            <p className="mt-0.5 line-clamp-1 text-xs text-fg-muted" title={actionMeta(a)}>{actionMeta(a)}</p>
            {a.reason ? <p className="mt-1 wrap-anywhere text-dense leading-relaxed text-fg-muted">Why later: {a.reason}</p> : null}
          </li>
        ))}
      </ul>
      {overbookedDays(data).map(({ date, hours }) => (
        <p key={date} className="text-xs text-fg-muted">
          {fmtDate(date)}: That day has about {hours} h planned. You can move some to another day.
        </p>
      ))}
      <p className="text-dense">
        <Link href={`${routes.student.plan}#pending-actions`} className={cn(link, tapTarget)}>
          {more > 0 ? `See all ${data.length} on your plan` : "Open your plan"}
        </Link>
      </p>
    </div>
  );
}

/** Status pill of an assigned test. Due dates stay neutral words (journey S44), never an alarm colour. */
export function assignedTag(row: AssignedTest, today: string): { label: string; tone: Tone } {
  const done = row.attempt;
  switch (accessOf(row)) {
    case "in_progress":
      return { label: row.deadline_at ? `In progress · until ${new Date(row.deadline_at).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(/ /g, "\u00a0")}` : "In progress", tone: "accent" };
    case "past_due":
      return { label: `Closed ${fmtDate(row.due_date)}`, tone: "neutral" };
    case "offline":
      return { label: "On paper in class", tone: "neutral" };
    case "no_attempts_left":
      return { label: "No attempts left", tone: "neutral" };
    case "submitted":
      return done?.result_withheld ? { label: "Awaiting release", tone: "neutral" } : { label: `Submitted ${fmtDate(done?.submitted_at)}`, tone: "ok" };
    default:
      return { label: dueText(row.due_date, today), tone: dueBucket(row.due_date, today) === "today" ? "info" : "neutral" };
  }
}

/** One assigned test: its status pill and size, then Start test, or the attempt once it is submitted. */
function AssignedRow({ row, today }: { row: AssignedTest; today: string }) {
  const done = row.attempt;
  const access = accessOf(row);
  const status = assignedTag(row, today);
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-dense font-semibold text-heading" title={row.title}>{row.title}</p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <Tag tone={status.tone}>{status.label}</Tag>
          {access === "open" ? <span className="whitespace-nowrap">{plural(row.total, "question")} · {row.duration_min} min</span> : null}
          {done && !done.result_withheld ? <span className="tabular-nums">{done.score}/{done.max_score}</span> : null}
        </p>
        {(row.max_attempts ?? 1) > 1 ? <p className="mt-0.5 text-xs text-fg-muted">{row.attempts_used ?? 0} of {row.max_attempts} attempts used</p> : null}
      </div>
      {done && !done.result_withheld && done.submission_id !== null ? (
        <LinkButton href={routes.student.report(done.submission_id)} size="sm">
          Open report
        </LinkButton>
      ) : null}
      {isOpen(row) ? (
        <LinkButton href={routes.student.take(row.test_id, row.assignment_id)} size="sm" variant="primary">
          {access === "in_progress" ? "Resume" : "Start"}
        </LinkButton>
      ) : null}
    </li>
  );
}

/**
 * "Due": tests the institute assigned to the batch (journey S21), then the actions the student kept for
 * later (S43, S44; the plan's own list). Dates are plain words ("Was due 2 Dec 2026"), never an alarm.
 */
export function DuePanel({
  assignments,
  studentKey,
  actions,
  limit = 3,
  skipId,
  openOnly = false,
  className,
}: {
  assignments: Loaded<AssignedTest[]>;
  studentKey: string | null;
  actions?: StudentActionState;
  limit?: number;
  /** Assignment already shown as the dashboard's next milestone. */
  skipId?: number | null;
  /** On the dashboard, show only tests still available with no submitted attempt. */
  openOnly?: boolean;
  className?: string;
}) {
  const [today] = useState(todayIst);
  const available = (assignments.data ?? []).filter((a) => a.assignment_id !== skipId && (!openOnly || (isOpen(a) && !a.attempt)));
  const open = available.filter(isOpen);
  const shown = (openOnly ? open : [...open, ...available.filter((a) => !isOpen(a))]).slice(0, limit);
  const more = open.length - Math.min(open.length, limit);
  const showTeacher = !openOnly || !assignments.data || shown.length > 0;

  return (
    <Panel id="due" icon={CalendarClock} title="Due" description={showTeacher ? "From your teacher, then what you planned." : "What you planned, earliest first."} className={className}>
      <div className="space-y-4">
        {showTeacher ? <section aria-labelledby="due-tests">
          <h4 id="due-tests" className="mb-2 text-xs font-bold text-fg-muted">
            From your teacher
          </h4>
          {!assignments.data && assignments.loading ? (
            <div aria-busy="true" className="space-y-2">
              <span role="status" className="sr-only">
                Loading the tests from your teacher
              </span>
              <Skeleton className="h-9 w-full" />
            </div>
          ) : !assignments.data ? (
            <ErrorState
              what="Could not load the tests from your teacher."
              onRetry={assignments.reload}
              retrying={assignments.loading}
              detail={errorMessage(assignments.error)}
            />
          ) : shown.length ? (
            <>
              <ul className="divide-y divide-line-soft">
                {shown.map((row) => (
                  <AssignedRow key={row.assignment_id} row={row} today={today} />
                ))}
              </ul>
              {more > 0 ? (
                <p className="mt-2 text-dense">
                  <LinkButton href={routes.student.tests} variant="quiet" size="sm">
                    {`See all ${open.length} tests to take`}
                  </LinkButton>
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-dense text-fg-muted">No test is assigned to you right now.</p>
          )}
        </section> : null}

        {studentKey || actions ? (
          <section aria-labelledby="due-actions" className={showTeacher ? "border-t border-line-soft pt-3" : undefined}>
            <h4 id="due-actions" className="mb-2 text-xs font-bold text-fg-muted">
              Pending actions
            </h4>
            {actions ? <SharedPendingDue actions={actions} limit={limit} /> : studentKey ? <PendingDue studentKey={studentKey} limit={limit} /> : null}
          </section>
        ) : null}
      </div>
    </Panel>
  );
}
