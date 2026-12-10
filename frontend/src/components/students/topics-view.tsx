"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ReteachCard } from "@/components/cohort/action-cards";
import { LogInterventionDialog, todayIso, type LogTarget } from "@/components/cohort/log-intervention-dialog";
import { useCohort } from "@/components/cohort/use-cohort";
import { useSession } from "@/components/shell/session-context";
import { useStaffRoutes } from "@/components/shell/staff-area";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { btn, nameLink, tag } from "@/components/ui/styles";
import { errorMessage, getInterventions } from "@/lib/api";
import type { CohortChapter, InterventionRecord, RosterRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { OutcomeChip } from "./bits";
import { pct0 } from "./format";
import { INTERVENTION_STATUS, InterventionWorkload } from "./intervention-workload";

/** The chapter's students below the line, listed inline (first 5, then "View all"). */
function ChapterStudents({ chapter, rows, records, onOpen }: {
  chapter: CohortChapter; rows: RosterRow[]; records: InterventionRecord[] | null;
  onOpen: (row: RosterRow, opener: HTMLElement) => void;
}) {
  const [all, setAll] = useState(false);
  const students = chapter.below_60_students;
  if (!students.length) return null;
  return <div>
    <ul className="flex flex-wrap items-center gap-x-4">
      {(all ? students : students.slice(0, 5)).map((student) => {
        const row = rows.find((r) => r.latest?.submission_id === student.submission_id);
        const last = records?.find((record) => record.student_ref === student.student_ref && record.topic === chapter.topic);
        return <li key={student.submission_id} className="inline-flex min-w-0 items-center gap-1.5 text-sm">
          {row ? <button type="button" onClick={(event) => onOpen(row, event.currentTarget)} className={cn(nameLink, "min-h-11 min-w-0 text-left min-[701px]:min-h-8")}>{student.student_name}</button>
            : <span className="min-w-0 break-words">{student.student_name}</span>}
          <span className="tabular-nums text-fg-muted">{pct0(student.mastery)}</span>
          {last ? <OutcomeChip status={last.outcome_status} change={last.outcome?.mastery_change ?? null} /> : null}
        </li>;
      })}
    </ul>
    {students.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((value) => !value)} className={cn(btn.quiet, "min-h-11 px-0 min-[701px]:min-h-8")}>
      {all ? "Show fewer" : `View all ${students.length} students`}
    </button> : null}
  </div>;
}

export function TopicsView({ rows, batchId, rubricId, branchId, refreshKey, onOpen, onLogged }: {
  rows: RosterRow[]; batchId: number | null; rubricId: number | null; branchId: number | null;
  refreshKey: number; onOpen: (row: RosterRow, opener: HTMLElement) => void; onLogged: () => void;
}) {
  const user = useSession();
  const staff = useStaffRoutes();
  const [classTarget, setClassTarget] = useState<LogTarget | null>(null);
  const { cohort, error, switching, refresh } = useCohort({ batch_id: batchId, test_id: rubricId, branch_id: branchId });
  const recordsKey = `${batchId}|${branchId}#${refreshKey}`;
  const [records, setRecords] = useState<{ key: string; data: InterventionRecord[] | null; error?: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const scopeQuery = { batch_id: batchId, branch_id: branchId };
    getInterventions(scopeQuery)
      .then((data) => { if (!cancelled) setRecords({ key: recordsKey, data: Array.isArray(data) ? data : [] }); })
      .catch((err) => { if (!cancelled) setRecords({ key: recordsKey, data: null, error: errorMessage(err) }); });
    return () => { cancelled = true; };
  }, [batchId, branchId, recordsKey]);
  useEffect(() => { if (refreshKey > 0) void refresh(); }, [refreshKey, refresh]);
  const current = records?.key === recordsKey ? records : null;
  // The chapter's latest intervention: its status, and a retest once one is logged and still open.
  const latestFor = (topic: string) => (current?.data ?? [])
    .filter((record) => record.topic === topic)
    .reduce<InterventionRecord | null>((last, record) => !last || record.applied_at > last.applied_at || (record.applied_at === last.applied_at && record.id > last.id) ? record : last, null);
  return <div className="space-y-3">
    {error ? <ErrorState what="Could not load chapters to re-teach." detail={error} onRetry={() => void refresh()} />
      : !cohort || switching ? <Skeleton className="h-72 w-full" /> : <ReteachCard key={`${batchId}|${rubricId}|${branchId}`} cohort={cohort} expanded
        onLog={(chapter) => setClassTarget({ topic: chapter.topic, subject: chapter.subject, today: todayIso(), taughtBy: user.name, students: chapter.below_60_students })}
        details={(chapter) => <ChapterStudents chapter={chapter} rows={rows} records={current?.data ?? null} onOpen={onOpen} />}
        actions={(chapter) => {
          const last = latestFor(chapter.topic);
          if (!last) return null;
          const status = last.status ?? "assigned";
          return <>
            <span className={cn(tag(status === "closed" ? "ok" : "neutral"), "whitespace-nowrap")}><span className="sr-only">Latest intervention: </span>{INTERVENTION_STATUS[status]}</span>
            {status !== "closed" ? <Link href={`${staff.newTest}?${new URLSearchParams({ objective: "reassessment", chapter: chapter.topic, intervention: String(last.id) })}`}
              className={cn(btn.quiet, "min-h-11 whitespace-nowrap px-0 sm:min-h-9")}>Assign retest</Link> : null}
          </>;
        }}
      />}
    <InterventionWorkload key={recordsKey} records={current?.data ?? null} error={current?.error} onUpdated={onLogged} />
    <LogInterventionDialog target={classTarget} onClose={() => setClassTarget(null)} onLogged={() => { void refresh(); onLogged(); }} />
  </div>;
}
