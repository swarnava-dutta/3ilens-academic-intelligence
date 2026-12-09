"use client";

import { useState } from "react";
import { CircleCheck, Clock3, TriangleAlert } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Notice } from "@/components/ui/notice";
import { Tag } from "@/components/ui/tag";
import type { FacultySummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt, signed } from "./format";
import { ageText, Disclosure } from "./owner-ui";
import { EmptyNote } from "./states";

function hours(f: FacultySummary): string {
  const v = f.median_release_hours ?? f.avg_release_hours;
  return v === null || v === undefined ? "—" : `${fmt(v)} h`;
}

/** "6 released, 19.5 h" (reports this person released, median hours from grading to release). */
function Releases({ f }: { f: FacultySummary }) {
  const n = f.reports_released ?? 0;
  if (n === 0) return <span className="whitespace-nowrap text-fg-muted">None released</span>;
  return (
    <span
      className="whitespace-nowrap tabular-nums"
      title={`${n} report${n === 1 ? "" : "s"} released by this person; median hours from grading to release`}
    >
      {n} released, {hours(f)}
    </span>
  );
}

function Awaiting({ f }: { f: FacultySummary }) {
  const n = f.awaiting_release ?? 0;
  if (!f.batches.length) return <span className="text-fg-muted">—</span>;
  return (
    <Tag
      tone={n > 0 ? "warn" : "ok"}
      icon={n > 0 ? Clock3 : CircleCheck}
      className="whitespace-nowrap tabular-nums"
      title={`${n} awaiting release${n > 0 && f.oldest_awaiting_days !== null && f.oldest_awaiting_days !== undefined ? `; oldest ${ageText(f.oldest_awaiting_days, true)}` : ""}`}
    >
      {n}
      {n > 0 && f.oldest_awaiting_days !== null && f.oldest_awaiting_days !== undefined ? (
        <>
          <span aria-hidden className="mx-1">·</span>
          <span className={cn("text-xs", f.oldest_awaiting_days >= 2 ? "text-warning" : "text-fg-muted")}>
            oldest {ageText(f.oldest_awaiting_days, true)}
          </span>
        </>
      ) : null}
    </Tag>
  );
}

function RiskOpen({ f }: { f: FacultySummary }) {
  if (!f.batches.length) return <span className="text-fg-muted">—</span>;
  if ((f.at_risk ?? 0) === 0) return <span className="text-fg-muted">None at risk</span>;
  const open = f.at_risk_unactioned ?? 0;
  return (
    <span className="tabular-nums" title={`${f.at_risk ?? 0} at risk, ${open} with no action since their latest test`}>
      <span className="whitespace-nowrap">{f.at_risk ?? 0} at risk</span>,{" "}
      <Tag tone={open > 0 ? "bad" : "ok"} icon={open > 0 ? TriangleAlert : CircleCheck}>{open} no action</Tag>
    </span>
  );
}

function Actions({ f }: { f: FacultySummary }) {
  if (!f.interventions_logged) return <span className="whitespace-nowrap text-fg-muted">None logged</span>;
  return (
    <span className="inline-flex flex-wrap gap-x-1 tabular-nums" title="Actions logged, measured at a later test, improved 5+ mastery points">
      <span className="whitespace-nowrap">{f.interventions_logged} logged,</span>
      <span className="whitespace-nowrap">{f.actions_measured ?? 0} measured,</span>
      <span className="whitespace-nowrap">{f.actions_improved ?? 0} improved</span>
    </span>
  );
}

/**
 * Faculty follow-through: what each lead's batches need (at-risk students with no action,
 * reports waiting) and what they have done (actions, releases). Names are free text (no accounts).
 */
export function FacultyTable({ faculty }: { faculty: FacultySummary[] }) {
  const [all, setAll] = useState(false);
  const ordered = faculty
    .slice()
    .sort(
      (a, b) =>
        (b.at_risk_unactioned ?? 0) - (a.at_risk_unactioned ?? 0) ||
        (b.awaiting_release ?? 0) - (a.awaiting_release ?? 0) ||
        a.name.localeCompare(b.name),
    );
  const rows = all ? ordered : ordered.slice(0, 5);
  const showChecked = ordered.some((f) => f.ocr_reviews > 0);
  const columns: DataTableColumn<FacultySummary>[] = [
    { key: "name", header: "Faculty", cell: (f) => <span className="whitespace-nowrap" title={f.progress_students ? `Same students, previous against latest whole-class test: ${signed(f.progress_change)} points (${f.progress_students} students; different papers, indicative)` : undefined}>{f.name}</span>, sortValue: (f) => f.name },
    { key: "batches", header: "Batches", cell: (f) => f.batches.length ? f.batches.join(", ") : <Tag tone="neutral">Reviewer only</Tag> },
    { key: "graded", header: "Students graded", align: "right", cell: (f) => f.batches.length ? (f.students_graded ?? f.students) : "—", sortValue: (f) => f.batches.length ? (f.students_graded ?? f.students) : null },
    { key: "risk", header: "At-risk students", cell: (f) => <RiskOpen f={f} />, sortValue: (f) => f.at_risk_unactioned ?? 0 },
    { key: "awaiting", header: "Awaiting release", cell: (f) => <Awaiting f={f} />, sortValue: (f) => f.awaiting_release ?? 0 },
    {
      key: "follow-through", header: "Follow-through", sortValue: (f) => f.reports_released ?? 0,
      cell: (f) => (
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
          <Actions f={f} /><span aria-hidden className="text-fg-muted">·</span><Releases f={f} />
          {showChecked ? <><span aria-hidden className="text-fg-muted">·</span><span className="whitespace-nowrap tabular-nums">{`${f.ocr_reviews} sheet${f.ocr_reviews === 1 ? "" : "s"} checked`}</span></> : null}
        </div>
      ),
    },
  ];

  if (rows.length === 0) {
    return <EmptyNote>No faculty recorded yet. Set a faculty lead on the institute dashboard.</EmptyNote>;
  }

  return (
    <div className="min-w-0 space-y-3">
      <Notice>
        Batches sit different papers. Review comparable progress and follow-through; these figures do not rank teachers
        or establish causal attribution. Names are free text until staff accounts exist.
      </Notice>
      <dl className="grid grid-cols-2 gap-3 rounded-control border border-border bg-kpi p-3">
        <div className="min-w-0">
          <dt className="text-xs text-fg-muted">Faculty in scope</dt>
          <dd className="text-figure font-extrabold text-heading">{ordered.length}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-fg-muted">With an action backlog</dt>
          <dd className="text-figure font-extrabold text-heading">{ordered.filter((f) => (f.at_risk_unactioned ?? 0) > 0).length}</dd>
        </div>
      </dl>
      <div id="owner-faculty-rows" className="min-w-0">
        <DataTable columns={columns} rows={rows} rowKey={(f) => f.name} caption="Faculty follow-through, ordered by action and release backlog" />
      </div>
      {ordered.length > 5 ? (
        <Disclosure open={all} onToggle={() => setAll((v) => !v)} controls="owner-faculty-rows">
          {all ? "Show fewer" : "View all " + ordered.length + " faculty"}
        </Disclosure>
      ) : null}
    </div>
  );
}
