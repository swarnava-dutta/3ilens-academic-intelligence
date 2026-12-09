"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import { CalendarClock, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { btn, link, tag } from "@/components/ui/styles";
import type { InterventionRecord, OutcomeStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtDate, KIND_LABELS } from "./format";

const SHOWN = 5;
const STATUS: Record<OutcomeStatus, { label: string; tone: "warn" | "ok" | "bad" | "neutral" }> = {
  pending: { label: "Awaiting reassessment", tone: "warn" },
  improved: { label: "Reassessed · improved", tone: "ok" },
  flat: { label: "Reassessed · no change", tone: "neutral" },
  declined: { label: "Reassessed · lower", tone: "bad" },
  not_assessed: { label: "Not assessed", tone: "neutral" },
};

const interventionColumns = (staff: ReturnType<typeof staffRoutes>): DataTableColumn<InterventionRecord>[] => [
  {
    key: "student",
    header: "Student / topic",
    cell: (record) => <span className="block min-w-0"><span className="block break-words">{record.student_name}</span><span className="block break-words text-xs font-normal text-fg-muted">{record.topic}</span></span>,
  },
  {
    key: "owner",
    header: "Type / owner",
    cell: (record) => <span className="block min-w-0"><span className="block">{KIND_LABELS[record.kind]}</span><span className="block break-words text-xs text-fg-muted">{record.applied_by}</span></span>,
  },
  {
    key: "status",
    header: "Logged / status",
    cell: (record) => <span className="flex min-w-0 flex-col items-start gap-1"><span className="whitespace-nowrap text-xs text-fg-muted">{fmtDate(record.applied_at)}</span><span className={tag(STATUS[record.outcome_status].tone)} title={STATUS[record.outcome_status].label}><span className="min-w-0 truncate">{STATUS[record.outcome_status].label}</span></span></span>,
  },
  {
    key: "evidence",
    header: "Evidence / action",
    stackFull: true,
    cell: (record) => <div className="flex flex-col items-start gap-1.5">
      {record.outcome ? <Link href={staff.report(record.outcome.follow_up_submission_id)} className={cn(link, "inline-flex min-h-11 items-center min-[701px]:min-h-0")}>View follow-up</Link> : <span className="text-xs text-fg-muted">No follow-up yet</span>}
      <Link href={`${staff.newTest}?objective=reassessment&chapter=${encodeURIComponent(record.topic)}`} className={cn(btn.secondary, "gap-1.5")}><RotateCcw className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />Assign retest</Link>
      <details className="max-w-full text-xs">
        <summary className="flex min-h-11 cursor-pointer items-center text-primary underline-offset-2 hover:underline sm:min-h-8">Action details</summary>
        <div className="space-y-1 pb-2 text-fg-muted">
          <p className="break-words">{record.action}</p>
          {record.hours !== null ? <p>{record.hours}h recorded</p> : null}
          {record.note ? <p className="break-words">{record.note}</p> : null}
          <Link href={staff.report(record.submission_id)} className={cn(link, "inline-flex min-h-11 items-center min-[701px]:min-h-0")}>View baseline</Link>
        </div>
      </details>
    </div>,
  },
];

/** The existing batch action records, with follow-up evidence and the current assessment workflow. */
export function InterventionWorkload({ records, error }: { records: InterventionRecord[] | null; error?: string }) {
  const staff = useStaffRoutes();
  const [showAll, setShowAll] = useState(false);
  const ordered = records ? [...records].sort((a, b) => b.applied_at.localeCompare(a.applied_at) || b.id - a.id) : [];
  return (
    <Panel
      icon={CalendarClock}
      title="Intervention workload & reassessment"
      description="Logged faculty actions · later submitted evidence shows the reassessment outcome"
      flush
    >
      {error ? <Notice tone="warn" className="m-3">Intervention records are unavailable. {error}</Notice> : <DataTable
        columns={interventionColumns(staff)}
        rows={showAll ? ordered : ordered.slice(0, SHOWN)}
        rowKey={(record) => record.id}
        caption="Intervention workload and reassessment evidence"
        loading={records === null}
        empty={<p className="m-3 rounded-control border border-dashed border-line px-4 py-6 text-center text-dense text-fg-muted">No records in this selection.</p>}
        dense
        flush
      />}
      {ordered.length > SHOWN ? <div className="border-t border-border-soft px-3 py-2.5"><button type="button" className={btn.secondary} aria-expanded={showAll} onClick={() => setShowAll((value) => !value)}>{showAll ? `Show first ${SHOWN}` : `View all ${ordered.length} records`}</button></div> : null}
    </Panel>
  );
}
