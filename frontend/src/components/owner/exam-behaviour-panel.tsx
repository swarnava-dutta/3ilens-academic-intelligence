"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Notice } from "@/components/ui/notice";
import { Tag } from "@/components/ui/tag";
import { nameLink } from "@/components/ui/styles";
import { MINUS, pct1 } from "@/lib/format";
import type { OwnerBehaviourRow, OwnerExamBehaviour, OwnerSignal } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt } from "./format";
import { Disclosure, fixed1, plain, SMALL_GROUP, SmallGroupTag } from "./owner-ui";
import { EmptyNote } from "./states";

const SMALL = SMALL_GROUP;

function Previous({ row }: { row: OwnerBehaviourRow }) {
  const prev = row.previous;
  if (!prev || prev.marks_lost_per_student === null || prev.current_marks_lost_per_student === null) {
    return <span className="text-fg-muted">—</span>;
  }
  const before = prev.marks_lost_per_student;
  const now = prev.current_marks_lost_per_student;
  const better = now < before - 0.04;
  const worse = now > before + 0.04;
  return (
    <span
      className="whitespace-nowrap tabular-nums text-fg"
      title={`Marks lost to wrong answers per student, same ${prev.students} students: ${prev.test}, then the latest test`}
    >
      {fixed1(before)} to {fixed1(now)}
      {better || worse ? (
        <Tag tone={better ? "ok" : "bad"} icon={better ? CircleCheck : TriangleAlert} className="ml-1">{better ? "fewer lost" : "more lost"}</Tag>
      ) : null}
    </span>
  );
}

/**
 * Exam behaviour tab (negatively marked MCQs): how much students attempt, how often an attempt is
 * right, and the marks lost to wrong answers, per batch on each student's latest MCQ test.
 */
export function ExamBehaviourPanel({
  behaviour,
  signals,
}: {
  behaviour: OwnerExamBehaviour | null;
  signals: OwnerSignal[];
}) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  const batches = behaviour?.by_batch ?? [];
  const rows = all ? batches : batches.slice(0, 5);
  if (!behaviour || rows.length === 0) {
    return <EmptyNote>No negatively marked MCQ papers graded yet.</EmptyNote>;
  }
  const overall = behaviour.overall;
  const insight = signals.find((s) => s.key === "under_attempting" || s.key === "over_attempting");
  const scheme = (overall?.scheme ?? "+4/-1").replace("-", MINUS);
  const be = overall?.break_even;

  const columns: DataTableColumn<OwnerBehaviourRow>[] = [
    { key: "batch", header: "Batch", cell: (r) => r.batch_id !== null ? <Link href={staff.cohort({ batch_id: r.batch_id })} className={cn(nameLink, "inline-flex min-h-11 items-center sm:min-h-0")}>{r.batch_name}</Link> : r.batch_name },
    { key: "paper", header: "Paper", cell: (r) => <span>{r.test}{r.tests > 1 ? <span className="ml-1 text-xs text-fg-muted">and {r.tests - 1} more</span> : null}</span> },
    { key: "students", header: "Students", align: "right", cell: (r) => <span>{r.students} {r.students < SMALL ? <SmallGroupTag n={r.students} /> : null}</span>, sortValue: (r) => r.students },
    { key: "attempted", header: "Attempted", align: "right", cell: (r) => <span title={r.attempted + " of " + r.mcqs + " MCQs"}>{pct1(r.attempt_rate_pct)}</span>, sortValue: (r) => r.attempt_rate_pct },
    { key: "accuracy", header: "Right when answered", align: "right", cell: (r) => <span title={r.correct + " right of " + r.attempted + " attempted"}>{pct1(r.accuracy_pct)}</span>, sortValue: (r) => r.accuracy_pct },
    { key: "lost", header: "Marks lost / student", align: "right", cell: (r) => <span title={fixed1(r.marks_lost) + " marks lost in all"}>{fixed1(r.marks_lost_per_student)}</span>, sortValue: (r) => r.marks_lost_per_student },
    { key: "blank", header: "Blank / student", align: "right", cell: (r) => <span title={r.blank + " of " + r.mcqs + " questions blank in all"}>{fmt(r.blank_per_student, 1)}</span>, sortValue: (r) => r.blank_per_student },
    { key: "previous", header: "Marks lost, previous test", cell: (r) => <Previous row={r} /> },
  ];

  return (
    <div className="min-w-0 space-y-3">
      <Notice>
        {insight ? <span className="font-medium text-fg">{insight.title}. </span> : null}
        {insight?.detail ? <span>{plain(insight.detail)} </span> : null}
        At {scheme} marking an answer pays once accuracy beats {be !== null && be !== undefined ? fmt(be * 100, 0) + "%" : "the break-even"}.
        Each student counts once, on their latest MCQ test; bonus questions are left out.
      </Notice>
      {overall ? (
        <dl className="grid grid-cols-2 gap-3 rounded-control border border-border bg-kpi p-3 sm:grid-cols-3">
          <div className="min-w-0"><dt className="text-xs text-fg-muted">Attempted</dt><dd className="text-figure font-extrabold text-heading">{pct1(overall.attempt_rate_pct)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-fg-muted">Right when answered</dt><dd className="text-figure font-extrabold text-heading">{pct1(overall.accuracy_pct)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-fg-muted">Marks lost / student</dt><dd className="text-figure font-extrabold text-heading">{fixed1(overall.marks_lost_per_student)}</dd></div>
        </dl>
      ) : null}
      <div id="owner-behaviour-rows" className="min-w-0">
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.batch_id ?? "all"} caption="Exam behaviour on negatively marked MCQs, per batch" />
      </div>
      {batches.length > 5 ? (
        <Disclosure open={all} onToggle={() => setAll((v) => !v)} controls="owner-behaviour-rows">
          {all ? "Show fewer" : "View all " + batches.length + " batches"}
        </Disclosure>
      ) : null}
      {overall ? (
        <p className="text-xs text-fg-muted">
          All batches: {overall.students} students, {overall.blank} of {overall.mcqs} questions left blank, {pct1(overall.attempt_rate_pct)} attempted,
          {" "}{pct1(overall.accuracy_pct)} right when attempted, {fixed1(overall.marks_lost_per_student)} marks lost per student
          {overall.tests > 1 ? " (pooled over " + overall.tests + " different tests, so a longer paper weighs more)" : ""}.
        </p>
      ) : null}
    </div>
  );
}
