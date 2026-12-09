"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import { ClipboardCheck } from "lucide-react";
import { useState } from "react";
import { Button, DataTable, EmptyState, LinkButton, Panel, Tag, type DataTableColumn } from "@/components/ui";
import type { AssignmentOut, TestSummary } from "@/lib/types";
import { DELIVERY_SHORT_LABEL, RESULT_VISIBILITY_LABEL, assignmentTargetLabel, assignmentTargetTitle, daysUntil, dueText } from "./format";

type AssignmentRow = { test: TestSummary; assignment: AssignmentOut };
const PREVIEW = 5;

const assignmentColumns = (staff: ReturnType<typeof staffRoutes>): DataTableColumn<AssignmentRow>[] => [
  {
    key: "assessment",
    header: "Assessment",
    cell: ({ test, assignment }) => (
      <span className="block min-w-0 max-w-[36ch] [overflow-wrap:anywhere]">
        <span className="line-clamp-2 text-balance font-semibold text-heading" title={test.title}>{test.title.replace(/(\d)-(?=\p{L})/gu, "$1\u2011")}</span>
        <span className="mt-0.5 block text-xs text-fg-muted">ASG-{assignment.id}</span>
      </span>
    ),
    sortValue: ({ test }) => test.title,
  },
  {
    key: "target",
    header: "Assigned to",
    cell: ({ assignment: a }) => (
      <Tag tone="info" className="min-w-0 max-w-full" title={`${assignmentTargetTitle(a)} · ${DELIVERY_SHORT_LABEL[a.delivery_mode ?? "online"]}`}>
        {assignmentTargetLabel(a)} · {DELIVERY_SHORT_LABEL[a.delivery_mode ?? "online"]}
      </Tag>
    ),
    sortValue: ({ assignment }) => assignmentTargetLabel(assignment),
  },
  {
    key: "responses",
    header: "Responses",
    cell: ({ assignment: a }) => <span className="text-dense tabular-nums">{a.submitted ?? 0} online · {a.printed_sheets ?? 0} printed sheets</span>,
  },
  {
    key: "deadline",
    header: "Deadline",
    cell: ({ assignment: a }) => <Tag tone={daysUntil(a.due_date) < 0 ? "neutral" : daysUntil(a.due_date) <= 2 ? "warn" : "info"}>{dueText(a.due_date)}</Tag>,
    sortValue: ({ assignment }) => assignment.due_date,
  },
  {
    key: "release",
    header: "Release policy",
    cell: ({ assignment: a }) => <Tag tone={a.result_visibility === "immediate" ? "info" : "neutral"}>{RESULT_VISIBILITY_LABEL[a.result_visibility ?? "after_release"]}</Tag>,
  },
  {
    key: "action",
    header: "Action",
    stackFull: true,
    cell: ({ test, assignment: a }) => (
      <LinkButton
        href={staff.intake({ test: test.id, batch_id: a.batch_id })}
        size="sm"
        aria-label={`View intake · ${test.title} · ${assignmentTargetLabel(a)}`}
      >
        View intake
      </LinkButton>
    ),
  },
];

export function AssignmentRegister({ tests }: { tests: TestSummary[] }) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  const records = tests.flatMap((test) => test.assignments.map((assignment) => ({ test, assignment })))
    .sort((a, b) => a.assignment.due_date.localeCompare(b.assignment.due_date) || b.assignment.id - a.assignment.id);
  return (
    <Panel
      title="Assignment register"
      icon={ClipboardCheck}
      description="Batch and student assignments · responses, deadlines and release policy."
      action={records.length > PREVIEW ? (
        <Button variant="quiet" size="sm" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `View all ${records.length}`}
        </Button>
      ) : null}
      flush
    >
      <DataTable
        caption="Assignment register, earliest deadline first"
        columns={assignmentColumns(staff)}
        rows={all ? records : records.slice(0, PREVIEW)}
        rowKey={({ assignment }) => assignment.id}
        empty={<EmptyState title="No assignments yet." body="Approve a paper, then assign it to a batch or to students." />}
      />
    </Panel>
  );
}
