"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { ErrorState, link, LinkButton, nameLink, Panel, Skeleton, tapTarget } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import type { TestSummary } from "@/lib/tests-api";
import type { DeliveryMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DELIVERY_SHORT_LABEL, assignmentTargetLabel } from "@/components/tests/format";
import { calendarDay, daysUntil } from "./format";

/** Assignments listed under the next one; the Tests page has the rest. */
const MORE_SHOWN = 2;

export interface DueTest {
  testId: number;
  assignmentId: number;
  title: string;
  audience: string;
  dueDate: string;
  deliveryMode?: DeliveryMode;
  submitted?: number;
  /** Whole days from today (0 = today). */
  days: number;
}

/** Every assignment due today or later, soonest first. */
export function upcomingAssignments(tests: TestSummary[], now: number): DueTest[] {
  const rows: DueTest[] = [];
  for (const t of tests) {
    for (const a of t.assignments ?? []) {
      const days = daysUntil(a.due_date, now);
      if (days >= 0) rows.push({
        testId: t.id, assignmentId: a.id, title: t.title, audience: assignmentTargetLabel(a), dueDate: a.due_date, days,
        deliveryMode: a.delivery_mode ?? "online", submitted: a.submitted ?? 0,
      });
    }
  }
  return rows.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title));
}

export function dueText(days: number, date: string): string {
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due ${calendarDay(date)}`;
}

/**
 * Saved tests assigned to a batch or students and not yet past their due date: the next one as a milestone card
 * with a button to open it, then the two after it.
 */
export function TestsDue({
  tests,
  error,
  loading,
  now,
  onRetry,
}: {
  tests: TestSummary[] | null;
  error: unknown;
  loading: boolean;
  now: number | null;
  onRetry: () => void;
}) {
  const staff = useStaffRoutes();
  const rows = tests && now !== null ? upcomingAssignments(tests, now) : null;
  const next = rows?.[0] ?? null;
  const more = rows?.slice(1, 1 + MORE_SHOWN) ?? [];
  const rest = rows ? rows.length - 1 - more.length : 0;

  return (
    <Panel
      id="tests-due"
      icon={CalendarClock}
      title="Tests Due"
      tone="info"
      action={
        <Link href={staff.tests} className={cn(link, tapTarget, "text-sm")}>
          All tests
        </Link>
      }
      className="scroll-mt-4"
    >
      {rows === null && error ? (
        <ErrorState what="Could not load the saved tests." onRetry={onRetry} retrying={loading} detail={errorMessage(error)} />
      ) : rows === null ? (
        <div aria-busy="true" className="space-y-2">
          <span role="status" className="sr-only">
            Loading the saved tests
          </span>
          <Skeleton className="mx-auto h-4 w-3/4" />
          <Skeleton className="mx-auto h-4 w-1/2" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : !next ? (
        <div className="text-center">
          <p className="text-sm font-bold text-heading">No test is due</p>
          <p className="mt-0.5 text-xs text-fg-muted">
            {tests && tests.length ? "Assign a saved test to a batch or to students with a due date." : "Make a mock or practice test from the question bank."}
          </p>
          <LinkButton
            href={tests && tests.length ? staff.tests : staff.newTest}
            variant="primary"
            className="mt-3 w-full"
          >
            {tests && tests.length ? "Open Tests" : "Make a Test"}
          </LinkButton>
        </div>
      ) : (
        <>
          <div className="text-center">
            <p className="text-base font-bold break-words text-heading">{next.title}</p>
            <p className={cn("mt-0.5 text-dense [overflow-wrap:anywhere]", next.days <= 1 ? "font-semibold text-warning" : "text-fg")}>
              {dueText(next.days, next.dueDate)} · {next.audience}
            </p>
            <p className="mt-0.5 text-xs text-fg-muted">
              {DELIVERY_SHORT_LABEL[next.deliveryMode ?? "online"]} · {next.submitted ?? 0} submitted
            </p>
            <LinkButton href={staff.test(next.testId)} variant="primary" className="mt-3 w-full">
              Open Test
            </LinkButton>
          </div>
          {more.length ? (
            <ul aria-label="Due next" className="mt-3 divide-y divide-line-soft border-t border-line-soft">
              {more.map((r) => (
                <li key={r.assignmentId} className="py-2">
                  <Link href={staff.test(r.testId)} className={cn(nameLink, tapTarget, "text-sm")}>
                    {r.title}
                  </Link>
                  <p className="text-xs text-fg-muted [overflow-wrap:anywhere]">
                    <span className={r.days <= 1 ? "font-semibold text-warning" : undefined}>{dueText(r.days, r.dueDate)}</span> ·{" "}
                    {r.audience} · {DELIVERY_SHORT_LABEL[r.deliveryMode ?? "online"]} · {r.submitted ?? 0} submitted
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
          {rest > 0 ? (
            <p className="mt-1 text-xs text-fg-muted">
              {rest} more due ·{" "}
              <Link href={staff.tests} className={cn(link, tapTarget)}>
                View all
              </Link>
            </p>
          ) : null}
        </>
      )}
    </Panel>
  );
}
