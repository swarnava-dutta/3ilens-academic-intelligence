"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { ScanLine } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StatusBadge } from "@/components/status-badge";
import { Button, DataTable, EmptyState, ErrorState, LinkButton, Panel, Tag, link, tapTarget, type DataTableColumn } from "@/components/ui";
import { onlineTestId } from "@/lib/student-api";
import { getTestSheets } from "@/lib/tests-admin-api";
import type { AssignmentOut, Submission, TestOut } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { assignmentTargetLabel, assignmentTargetTitle, fmtDate } from "./format";

export function PrintedSheets({ test, assignments, onCountsChanged }: {
  test: TestOut;
  assignments: AssignmentOut[] | null;
  onCountsChanged: () => Promise<void>;
}) {
  const staff = useStaffRoutes();
  const sheets = useAsync(useCallback(() => getTestSheets(test.id), [test.id]));
  const draft = test.status === "draft";
  const [showAll, setShowAll] = useState(false);
  const rows = sheets.data?.filter((row) => row.origin !== "assignment" && row.input_kind !== "voice" && onlineTestId(row) === null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at)) ?? null;
  const pending = Boolean(rows?.some((row) => row.status === "PENDING" || row.status === "PROCESSING"));
  const reloadSheets = sheets.reload;

  useEffect(() => {
    if (!pending) return;
    let refreshing = false;
    const timer = setInterval(() => {
      if (refreshing) return;
      refreshing = true;
      void reloadSheets().then(onCountsChanged).finally(() => { refreshing = false; });
    }, 10_000);
    return () => clearInterval(timer);
  }, [pending, reloadSheets, onCountsChanged]);

  const targetOf = new Map((assignments ?? []).map((a) => [a.id, assignmentTargetLabel(a)]));
  const targetTitleOf = new Map((assignments ?? []).map((a) => [a.id, assignmentTargetTitle(a)]));

  const columns: DataTableColumn<Submission>[] = [
    { key: "student", header: "Student", cell: (row) => <span className="font-medium text-heading [overflow-wrap:anywhere]">{row.student_name}</span>, sortValue: (row) => row.student_name },
    { key: "target", header: "Assigned to", cell: (row) => row.assignment_id ? <Tag tone="info" className="min-w-0 max-w-full" title={targetTitleOf.get(row.assignment_id) ?? "Assigned"}><span className="min-w-0 truncate">{targetOf.get(row.assignment_id) ?? "Assigned"}</span></Tag> : <span className="text-fg-muted">Not assigned</span>, hideBelow: "sm" },
    {
      key: "status", header: "Status", cell: (row) => <div className="space-y-1">
        <StatusBadge status={row.status} />
        {row.error_message ? <p className="text-xs text-danger [overflow-wrap:anywhere]">{row.error_message}</p> : null}
      </div>,
    },
    { key: "date", header: "Received", cell: (row) => <span className="whitespace-nowrap tabular-nums">{fmtDate(row.created_at)}</span>, sortValue: (row) => row.created_at, hideBelow: "md" },
    { key: "report", header: "Report", align: "right", cell: (row) => <Link href={staff.report(row.id)} className={`${link} ${tapTarget} whitespace-nowrap`}>Open report</Link> },
  ];

  return (
    <Panel
      id="printed-sheets"
      title="Printed sheets"
      icon={ScanLine}
      description="Grading status and reports for this test's printed answer sheets."
      action={!draft ? <LinkButton href={staff.intake({ test: test.id })} variant="primary" icon={ScanLine}>Grade printed sheets</LinkButton> : undefined}
      flush
    >
      {sheets.error && sheets.data ? <div className="px-3 pb-4 sm:px-4"><ErrorState what="Could not refresh printed sheets." onRetry={sheets.reload} retrying={sheets.loading} /></div> : null}
      <DataTable caption="Printed answer sheets for this test, newest first" columns={columns} rows={showAll ? rows : rows?.slice(0, 5) ?? null} rowKey={(row) => row.id}
        defaultSort={{ key: "date", dir: "desc" }} loading={!sheets.data && sheets.loading}
        error={!sheets.data && !sheets.loading ? <ErrorState what="Could not load printed sheets." onRetry={sheets.reload} retrying={sheets.loading} /> : undefined}
        empty={<EmptyState title="No printed sheets for this test yet." body={draft ? "Approve this test after checking its paper and key before grading printed sheets." : "Choose Grade printed sheets to upload an answer sheet on Intake."} />} />
      {rows && rows.length > 5 ? <div className="border-t border-line-soft px-3 py-2 sm:px-4"><Button variant="quiet" size="sm" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>{showAll ? "Show fewer" : `View all ${rows.length} printed sheets`}</Button></div> : null}
    </Panel>
  );
}
