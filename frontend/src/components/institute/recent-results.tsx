"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { FileText } from "lucide-react";
import { link, nameLink, Panel, Skeleton, tapTarget } from "@/components/ui";
import { formatDay } from "@/components/workspace/format";
import type { Batch, Submission, TestOption } from "@/lib/types";
import { cn } from "@/lib/utils";
import { paperKey, pctWhole, sheetPct, timeOf } from "./format";

const SHOWN = 5;

export interface Sitting {
  key: string;
  batchId: number;
  batchName: string;
  /** The newest sheet's key (Cohort opens on it). */
  rubricId: number;
  testName: string;
  students: number;
  sheets: number;
  averagePct: number | null;
  /** Newest grading time (ms). */
  last: number;
  released: number;
  /** Incomplete attempts (under half answered): listed, not counted in Students or the average. */
  incomplete: number;
}

/**
 * Graded sheets grouped into test sittings: one batch and one paper (the same answer key, by its
 * hash), newest first. A paper graded in two uploads is still one sitting.
 */
export function sittingsOf(submissions: Submission[], batches: Batch[] | null, tests: TestOption[] | null): Sitting[] {
  const names = new Map((tests ?? []).map((t) => [t.rubric_id, t.name]));
  const batchNames = new Map((batches ?? []).map((b) => [b.id, b.name]));
  const groups = new Map<string, Submission[]>();
  for (const s of submissions) {
    if (s.status !== "COMPLETED") continue;
    const key = `${s.batch_id}|${paperKey(s)}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const out: Sitting[] = [];
  for (const [key, rows] of groups) {
    const newest = rows.reduce((a, b) => (timeOf(b.completed_at ?? b.updated_at) > timeOf(a.completed_at ?? a.updated_at) ? b : a));
    // The latest sheet per student: a student graded twice on one paper counts once.
    const latestByStudent = new Map<string, Submission>();
    for (const s of rows) {
      if (s.partial_attempt) continue;
      const prev = latestByStudent.get(s.student_ref);
      if (!prev || timeOf(s.created_at) > timeOf(prev.created_at)) latestByStudent.set(s.student_ref, s);
    }
    const pcts = [...latestByStudent.values()].map(sheetPct).filter((v): v is number => v !== null);
    out.push({
      key,
      batchId: newest.batch_id,
      batchName: batchNames.get(newest.batch_id) ?? `Batch ${newest.batch_id}`,
      rubricId: newest.rubric_id,
      testName: names.get(newest.rubric_id) ?? "Uploaded answer key",
      students: latestByStudent.size,
      sheets: rows.length,
      averagePct: pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null,
      last: timeOf(newest.completed_at ?? newest.updated_at),
      released: rows.filter((s) => s.release_status === "RELEASED").length,
      incomplete: rows.filter((s) => s.partial_attempt).length,
    });
  }
  return out.sort((a, b) => b.last - a.last);
}

/** "Recent results": the latest test sittings, each opening its Cohort view. */
export function RecentResults({
  sittings,
  unavailable = false,
}: {
  sittings: Sitting[] | null;
  /** The sheets could not be loaded (the focal module says why and offers Try again). */
  unavailable?: boolean;
}) {
  const staff = useStaffRoutes();
  return (
    <Panel
      id="recent-results"
      icon={FileText}
      title="Recent Results"
      description="Each paper once per batch · average of each student's latest sheet"
      className="scroll-mt-4"
    >
      {sittings === null && unavailable ? (
        <p className="text-dense text-fg-muted">Results show here once the answer sheets load.</p>
      ) : sittings === null ? (
        <div aria-busy="true" className="space-y-2">
          <span role="status" className="sr-only">
            Loading the results
          </span>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : sittings.length === 0 ? (
        <p className="text-dense text-fg-muted">
          No paper graded yet.{" "}
          <Link href={staff.intake()} className={link}>
            Go to Intake
          </Link>
        </p>
      ) : (
        <>
          <ul className="-mt-1 divide-y divide-line-soft">
            {sittings.slice(0, SHOWN).map((s) => (
              <li key={s.key} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <Link
                    href={staff.cohort({ batch_id: s.batchId, rubric_id: s.rubricId })}
                    className={cn(nameLink, tapTarget, "text-sm break-words")}
                  >
                    {s.testName}
                  </Link>
                  <p className="flex flex-wrap gap-x-1 text-xs text-fg-muted tabular-nums">
                    <span>{s.batchName}</span>
                    <span className="whitespace-nowrap">· {s.students === 1 ? "1 student" : `${s.students} students`}</span>
                    <span className="whitespace-nowrap">· {Number.isFinite(s.last) ? formatDay(new Date(s.last).toISOString()) : "—"}</span>
                  </p>
                  {s.incomplete ? (
                    <p className="text-xs text-fg-muted">
                      {s.incomplete === 1 ? "1 incomplete attempt" : `${s.incomplete} incomplete attempts`} left out
                    </p>
                  ) : null}
                </div>
                <p className="shrink-0 text-right">
                  <span className="block text-base font-extrabold tabular-nums text-heading">{pctWhole(s.averagePct)}</span>
                  <span className="block text-xs text-fg-muted">average</span>
                </p>
              </li>
            ))}
          </ul>
          {sittings.length > SHOWN ? (
            <p className="mt-1 border-t border-line-soft pt-2 text-xs text-fg-muted">
              {SHOWN} of {sittings.length} papers ·{" "}
              <Link href={staff.cohort()} className={cn(link, tapTarget)}>
                View all
              </Link>
            </p>
          ) : null}
        </>
      )}
    </Panel>
  );
}
