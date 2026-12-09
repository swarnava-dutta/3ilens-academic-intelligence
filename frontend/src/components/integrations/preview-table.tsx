"use client";

import { useState } from "react";
import { CircleCheck, TableProperties, TriangleAlert } from "lucide-react";
import { fmt, fmtDate, NET_TOOLTIP, pct } from "@/components/owner/format";
import { DemoTag } from "@/components/owner/states";
import { UrgencyBadge } from "@/components/shared/urgency-badge";
import { Button, DataTable, EmptyState, Panel, Tag, type DataTableColumn } from "@/components/ui";
import type { LmsResultRow } from "@/lib/types";

const PREVIEW_ROWS = 5;

function Status({ row }: { row: LmsResultRow }) {
  const released = row.release_status === "RELEASED";
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
      <Tag tone={released ? "ok" : "warn"} icon={released ? CircleCheck : TriangleAlert}>
        {released ? "Released" : "Provisional"}
      </Tag>
      {row.input_kind === "voice" ? <span className="text-fg-muted">Voice</span> : null}
    </span>
  );
}

const COLUMNS: readonly DataTableColumn<LmsResultRow>[] = [
  {
    key: "student",
    header: "Student",
    cell: (r) => (
      <span className="block min-w-0">
        <span className="break-words">{r.student_name}</span>
        <span className="block break-all font-mono text-xs font-normal text-fg-muted">{r.student_ref}</span>
      </span>
    ),
  },
  {
    key: "paper",
    header: "Batch / paper",
    cell: (r) => (
      <span className="block min-w-0">
        <span className="flex flex-wrap items-center gap-1">{r.batch_name} {r.is_demo ? <DemoTag /> : null}</span>
        <span className="block break-words text-xs text-fg-muted">{r.test_name} {r.test_version}</span>
      </span>
    ),
  },
  {
    key: "score",
    header: "Observed score",
    align: "right",
    cell: (r) => (
      <span title={NET_TOOLTIP}>
        <span className="font-semibold text-heading">{fmt(r.score)}/{fmt(r.total_marks)}</span>
        <span className="block text-xs text-fg-muted">{pct(r.percentage)}</span>
      </span>
    ),
  },
  { key: "urgency", header: "Urgency", cell: (r) => <UrgencyBadge urgency={r.urgency} size="sm" /> },
  { key: "status", header: "Status", cell: (r) => <Status row={r} /> },
  { key: "evaluated", header: "Evaluated", cell: (r) => <span className="text-xs text-fg-muted">{fmtDate(r.evaluated_at)}</span> },
];

/** The same export fields stay available in the table and its stacked phone layout. */
export function LmsPreviewTable({ rows }: { rows: LmsResultRow[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, PREVIEW_ROWS);
  return (
    <Panel
      title="LMS results preview"
      icon={TableProperties}
      description={`Showing ${shown.length} of ${rows.length} returned rows.`}
      flush
    >
      <DataTable
        columns={COLUMNS}
        rows={shown}
        rowKey={(r) => r.submission_id}
        caption={`LMS results export: ${shown.length} of ${rows.length} preview rows`}
        className="max-h-96 overflow-y-auto"
        empty={<EmptyState title="No results to export yet" body="The key works, but there are no released or provisional results." />}
      />
      {rows.length > PREVIEW_ROWS ? (
        <div className="border-t border-line-soft px-3 py-2">
          <Button variant="quiet" size="sm" aria-expanded={all} onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `View all ${rows.length} preview rows`}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
