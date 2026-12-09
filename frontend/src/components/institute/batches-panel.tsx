"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { School } from "lucide-react";
import { link, Panel, Skeleton, tapTarget } from "@/components/ui";
import { formatDay } from "@/components/workspace/format";
import type { Batch, Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { calendarDay, timeOf } from "./format";

interface BatchRow {
  batch: Batch;
  students: number;
  sheets: number;
  /** Newest grading time (ms), NaN when nothing is graded. */
  last: number;
}

const SHOWN = 5;

function rowsOf(batches: Batch[], submissions: Submission[]): BatchRow[] {
  return batches.map((batch) => {
    const mine = submissions.filter((s) => s.batch_id === batch.id);
    const graded = mine.filter((s) => s.status === "COMPLETED");
    const last = graded.reduce((max, s) => Math.max(max, timeOf(s.completed_at ?? s.updated_at)), Number.NEGATIVE_INFINITY);
    return {
      batch,
      students: new Set(graded.map((s) => s.student_ref)).size,
      sheets: mine.length,
      last: Number.isFinite(last) ? last : Number.NaN,
    };
  });
}

function lastAssessed(row: BatchRow): string {
  return (Number.isFinite(row.last) ? formatDay(new Date(row.last).toISOString()) : null) ?? "Not assessed yet";
}

function examText(batch: Batch): string | null {
  if (!batch.exam_date || batch.exam_date_assumed) return null;
  return `${batch.exam || "Exam"} on ${calendarDay(batch.exam_date)}`;
}

function BatchItem({ row: r }: { row: BatchRow }) {
  const staff = useStaffRoutes();
  const assessed = lastAssessed(r);
  return (
    <li className="py-2" title={[r.batch.name, r.batch.faculty_lead, Number.isFinite(r.last) ? `Last assessed ${assessed}` : assessed].filter(Boolean).join(" · ")}>
      <p className="flex min-w-0 items-baseline justify-between gap-2 text-heading">
        <span className="min-w-0 truncate text-sm font-semibold" title={r.batch.name}>{r.batch.name}</span>
        <span className="shrink-0 whitespace-nowrap text-xs tabular-nums">{r.students} graded</span>
      </p>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-fg-muted">
        <p className="tabular-nums">
          <span className="whitespace-nowrap">{r.sheets === 1 ? "1 sheet" : `${r.sheets} sheets`}</span> ·{" "}
          <span className="whitespace-nowrap" aria-label={Number.isFinite(r.last) ? `Last assessed ${assessed}` : undefined}>{assessed}</span>
        </p>
        <Link
          href={staff.students({ batch_id: r.batch.id })}
          className={cn(link, tapTarget, "whitespace-nowrap text-xs")}
          aria-label={`Students of ${r.batch.name}`}
        >
          Students
        </Link>
        <Link
          href={staff.cohort({ batch_id: r.batch.id })}
          className={cn(link, tapTarget, "whitespace-nowrap text-xs")}
          aria-label={`Cohort of ${r.batch.name}`}
        >
          Cohort
        </Link>
      </div>
    </li>
  );
}

/**
 * The institution's batches: students graded, sheets uploaded, when the batch was last assessed (a
 * batch with no graded sheet says "Not assessed yet", never a score), and its exam date, with links
 * to its Students and Cohort pages. A compact list, so it fits the dashboard's side column.
 */
export function BatchesPanel({
  batches,
  submissions,
  unavailable = false,
}: {
  batches: Batch[] | null;
  submissions: Submission[] | null;
  /** The batches or sheets could not be loaded: say so instead of a skeleton. */
  unavailable?: boolean;
}) {
  const staff = useStaffRoutes();
  const rows = batches && submissions ? rowsOf(batches, submissions) : null;
  const examDates = [...new Set((batches ?? []).map(examText).filter((date): date is string => date !== null))];

  return (
    <Panel
      id="batches"
      icon={School}
      title="Batches"
      description={examDates.length === 1 ? <span className="text-pretty">{examDates[0]}</span> : examDates.length > 1 ? (
        <details>
          <summary className="min-h-11 cursor-pointer rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-0">Exam dates</summary>
          <ul className="mt-1 space-y-1">
            {(batches ?? []).filter((batch) => examText(batch) !== null).map((batch) => (
              <li key={batch.id} className="text-pretty">{batch.name} · {examText(batch)}</li>
            ))}
          </ul>
        </details>
      ) : undefined}
      action={
        <Link href={staff.settings} className={cn(link, tapTarget, "text-sm")}>
          Settings
        </Link>
      }
      className="scroll-mt-4"
    >
      {rows === null && unavailable ? (
        <p className="text-dense text-fg-muted">The batches show here once the server answers.</p>
      ) : rows === null ? (
        <div aria-busy="true" className="space-y-2">
          <span role="status" className="sr-only">
            Loading the batches
          </span>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-dense text-fg-muted">
          No batches yet.{" "}
          <Link href={staff.settings} className={link}>
            Add one in Settings
          </Link>
        </p>
      ) : (
        <>
          <ul className="-mt-1 divide-y divide-line-soft">
            {rows.slice(0, SHOWN).map((r) => <BatchItem key={r.batch.id} row={r} />)}
          </ul>
          {rows.length > SHOWN ? (
            <details className="border-t border-line-soft pt-2">
              <summary className={cn(link, tapTarget, "cursor-pointer text-xs")}>View all {rows.length} batches</summary>
              <ul className="divide-y divide-line-soft">
                {rows.slice(SHOWN).map((r) => <BatchItem key={r.batch.id} row={r} />)}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </Panel>
  );
}
