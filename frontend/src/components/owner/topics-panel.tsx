"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import Link from "next/link";
import { useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Tag } from "@/components/ui/tag";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import type { OwnerHiddenTopic, OwnerTopicGap, TopicPoint } from "@/lib/types";
import { nameLink } from "@/components/ui/styles";
import { cn } from "@/lib/utils";
import { pct } from "./format";
import { Disclosure, MasteryBar, subjectFill } from "./owner-ui";
import { EmptyNote } from "./states";

const FIRST = 5;

function cohortHref(staff: ReturnType<typeof staffRoutes>, gap: OwnerTopicGap): string {
  const batch = gap.batch_ids.length === 1 ? `&batch_id=${gap.batch_ids[0]}` : "";
  return `${staff.cohort()}?topic=${encodeURIComponent(gap.topic)}${batch}`;
}

function hiddenNote(hidden: OwnerHiddenTopic[]): string | null {
  if (!hidden.length) return null;
  const subjects = hidden.filter((h) => h.reason === "subject_only");
  const few = hidden.filter((h) => h.reason === "few_students");
  const parts: string[] = [];
  if (few.length) parts.push(`seen by fewer than 3 students (${few.length})`);
  if (subjects.length) parts.push(`named only by subject (${subjects.map((h) => h.topic).join(", ")})`);
  return `${hidden.length} topic${hidden.length === 1 ? "" : "s"} hidden: ${parts.join(" or ")}.`;
}

/**
 * Topics tab: chapter-level topics seen by 3+ students, weakest first (mean mastery over each
 * student's latest test). Subject-only names and tiny samples are listed in a footnote.
 */
export function TopicsPanel({
  gaps,
  hidden,
  fallback,
}: {
  gaps: OwnerTopicGap[] | null;
  hidden: OwnerHiddenTopic[];
  fallback: TopicPoint[];
}) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  if (gaps === null) {
    // Older API: only the five weakest topics, without student counts.
    return fallback.length ? (
      <ul className="divide-y divide-line-soft">
        {fallback.map((t) => (
          <li key={t.topic} className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-2 text-dense">
            <span className="text-fg">{t.topic}</span>
            <MasteryBar value={t.mastery} barClass={subjectFill(t.subject)} />
          </li>
        ))}
      </ul>
    ) : (
      <EmptyNote>Topics appear once at least 3 students have been graded on them.</EmptyNote>
    );
  }
  if (gaps.length === 0) {
    return (
      <div className="space-y-2">
        <EmptyNote>Topics appear once at least 3 students have been graded on them.</EmptyNote>
        {hiddenNote(hidden) ? <Notice>{hiddenNote(hidden)}</Notice> : null}
      </div>
    );
  }
  const rows = all ? gaps : gaps.slice(0, FIRST);
  const note = hiddenNote(hidden);
  const columns: DataTableColumn<OwnerTopicGap>[] = [
    {
      key: "topic", header: "Chapter", sortValue: (g) => g.topic,
      cell: (g) => <div className="min-w-0"><Link href={cohortHref(staff, g)} className={cn(nameLink, "inline-flex min-h-11 items-center sm:min-h-0")}>{g.topic}</Link>{g.subject ? <p className="text-xs font-normal text-fg-muted">{g.subject}</p> : null}</div>,
    },
    { key: "mastery", header: "Mastery", sortValue: (g) => g.mastery, cell: (g) => <span title={`${g.mastery.toFixed(1)}% mean mastery · Each student's latest test`}><MasteryBar value={g.mastery} barClass={subjectFill(g.subject)} /></span> },
    { key: "students", header: "Evidence n", align: "right", sortValue: (g) => g.students, cell: (g) => g.students },
    { key: "below", header: "Below 40%", align: "right", sortValue: (g) => g.below_40, cell: (g) => <Tag tone={g.below_40 > 0 ? "warn" : "ok"} icon={g.below_40 > 0 ? TriangleAlert : CircleCheck}>{g.below_40} of {g.students}</Tag> },
    { key: "batches", header: "Batches", cell: (g) => g.batches.join(", ") },
    { key: "action", header: "Action", hideBelow: "sm", cell: (g) => <Link href={cohortHref(staff, g)} className={cn(nameLink, "inline-flex min-h-11 items-center sm:min-h-0")} aria-label={"Open " + g.topic + " in cohort"}>Open in cohort</Link> },
  ];

  return (
    <div className="min-w-0 space-y-3">
      <Notice>
        Graded institute evidence only, weakest first. Each student contributes their latest test; per-topic counts are
        shown. Not assessed is not scored as weakness.
      </Notice>
      <dl className="grid grid-cols-2 gap-3 rounded-control border border-border bg-kpi p-3">
        <div className="min-w-0"><dt className="text-xs text-fg-muted">Chapters in scope</dt><dd className="text-figure font-extrabold text-heading">{gaps.length}</dd></div>
        <div className="min-w-0"><dt className="text-xs text-fg-muted">Lowest mean mastery</dt><dd className="text-figure font-extrabold text-heading">{pct(Math.min(...gaps.map((g) => g.mastery)))}</dd></div>
      </dl>
      <div id="owner-topics-rows" className="min-w-0">
        <DataTable columns={columns} rows={rows} rowKey={(g) => g.topic} caption="Chapters by mean mastery, weakest first, with student evidence counts" />
      </div>
      {gaps.length > FIRST ? (
        <Disclosure open={all} onToggle={() => setAll((v) => !v)} controls="owner-topics-rows">
          {all ? "Show the weakest 5" : "View all " + gaps.length + " chapters"}
        </Disclosure>
      ) : null}
      {note ? <Notice>{note}</Notice> : null}
    </div>
  );
}
