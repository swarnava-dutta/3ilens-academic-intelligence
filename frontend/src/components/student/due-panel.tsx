"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { actionMeta, bucketOf, type PendingBucket } from "@/components/report/pending-actions";
import { ErrorState, LinkButton, Skeleton, Tag, type Tone } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { AssignedTest } from "@/lib/types";
import { LABELS, accessOf, dueBucket, dueText, fmtDate, isOpen, testTitle, todayIst } from "./format";
import type { StudentActionState } from "./home-side";

type Loaded<T> = { data: T | null; error: unknown; loading: boolean; reload: () => void };

const BUCKET_LABEL: Record<PendingBucket, string> = { overdue: "Overdue", today: "Today", upcoming: "Upcoming" };
/** Neutral pills: a date is information, never an alarm (journey S44). */
const BUCKET_TONE: Record<PendingBucket, Tone> = { overdue: "neutral", today: "info", upcoming: "neutral" };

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
      return done?.result_withheld ? { label: "Awaiting release", tone: "neutral" } : { label: "Marked", tone: "ok" };
    default:
      return { label: dueText(row.due_date, today), tone: dueBucket(row.due_date, today) === "today" ? "info" : "neutral" };
  }
}

/** One open assigned test: its status pill and size, then Start (or Resume). */
function AssignedRow({ row, today }: { row: AssignedTest; today: string }) {
  const access = accessOf(row);
  const status = assignedTag(row, today);
  const name = testTitle(row.title, row.test_id);
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-dense font-semibold text-heading" title={name}>{name}</p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <Tag tone={status.tone}>{status.label}</Tag>
          {access === "open" ? <span className="whitespace-nowrap">{plural(row.total, "question")} · {row.duration_min} min</span> : null}
        </p>
      </div>
      <LinkButton href={routes.student.take(row.test_id, row.assignment_id)} size="sm" aria-label={`${access === "in_progress" ? "Resume" : LABELS.startTest}: ${name}`}>
        {access === "in_progress" ? "Resume" : LABELS.startTest}
      </LinkButton>
    </li>
  );
}

/**
 * "Due" inside the dashboard's Up next card: other open tests from the teacher (journey S21), then the
 * actions kept for later that are due today or overdue (S43, S44), at most `limit` in all. Dates are
 * plain words, never an alarm. Nothing due: nothing shown (the Study Plan lists every pending action).
 */
export function DuePanel({
  assignments,
  actions,
  limit = 2,
  skipId,
}: {
  assignments: Loaded<AssignedTest[]>;
  actions: StudentActionState;
  limit?: number;
  /** Assignment already shown as the card's next milestone. */
  skipId?: number | null;
}) {
  const [today] = useState(todayIst);
  if (!assignments.data || !actions.data) {
    if (assignments.loading || actions.loading) {
      return (
        <div aria-busy="true" className="mt-3 space-y-2 border-t border-line-soft pt-3">
          <span role="status" className="sr-only">Loading what is due</span>
          <Skeleton className="h-9 w-full" />
        </div>
      );
    }
    const failed = !assignments.data ? assignments : actions;
    return (
      <ErrorState
        className="mt-3"
        what={!assignments.data ? "Could not load the tests from your teacher." : "Could not load your pending actions."}
        onRetry={() => void failed.reload()}
        retrying={failed.loading}
        detail={errorMessage(failed.error)}
      />
    );
  }
  const tests = assignments.data.filter((a) => a.assignment_id !== skipId && isOpen(a) && !a.attempt).slice(0, limit);
  const due = actions.data.filter((a) => bucketOf(a, today) !== "upcoming").slice(0, Math.max(0, limit - tests.length));
  if (!tests.length && !due.length) return null;
  return (
    <section aria-labelledby="up-next-due" className="mt-3 border-t border-line-soft pt-3">
      <h3 id="up-next-due" className="mb-2 text-xs font-bold text-fg-muted">Due</h3>
      <ul className="divide-y divide-line-soft">
        {tests.map((row) => <AssignedRow key={`test-${row.assignment_id}`} row={row} today={today} />)}
        {due.map((a) => (
          <li key={`action-${a.id}`} className="py-2.5 first:pt-0 last:pb-0">
            <Tag icon={CalendarDays} tone={BUCKET_TONE[bucketOf(a, today)]}>{BUCKET_LABEL[bucketOf(a, today)]}</Tag>
            <p className="mt-1 line-clamp-2 text-dense font-semibold leading-snug text-heading" title={a.title}>{a.title}</p>
            <p className="mt-0.5 line-clamp-1 text-xs text-fg-muted" title={actionMeta(a)}>{actionMeta(a)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
