"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import Link from "next/link";
import { Target } from "lucide-react";
import { ErrorState, link, nameLink, Panel, Skeleton, Tag, tapTarget } from "@/components/ui";
import { studentParam, whyFirst } from "@/components/students/format";
import { errorMessage } from "@/lib/api";
import type { RosterRow, StudentRoster } from "@/lib/types";
import { cn } from "@/lib/utils";
import { pctWhole } from "./format";

const SHOWN = 5;

/** A student's row on the Students page (its drawer opens on ?student=). */
function studentHref(staff: ReturnType<typeof staffRoutes>, row: RosterRow): string {
  return `${staff.students()}?${new URLSearchParams({ student: studentParam(row) }).toString()}`;
}

/** Flagged students in the roster's priority order (tier 1 first), lowest latest score next. */
export function actFirstRows(roster: StudentRoster): RosterRow[] {
  return roster.rows
    .filter((r) => r.priority.tier !== null && r.latest)
    .sort((a, b) => (a.priority.tier ?? 9) - (b.priority.tier ?? 9) || (a.latest?.pct ?? 0) - (b.latest?.pct ?? 0));
}

const lower = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

/**
 * "Act on first": the top five flagged students as a ranked list (rank circle, name, batch and why),
 * each opening their row on the Students page, where an action is logged. Students with no graded
 * sheet are not ranked.
 */
export function ActOnFirst({
  roster,
  error,
  loading,
  onRetry,
}: {
  roster: StudentRoster | null;
  error: unknown;
  loading: boolean;
  onRetry: () => void;
}) {
  const staff = useStaffRoutes();
  const rows = roster ? actFirstRows(roster) : null;
  const shown = rows?.slice(0, SHOWN) ?? [];
  const reasons = shown.map(whyFirst);
  const same = shown.length > 1 && reasons.every((r) => r === reasons[0]) ? reasons[0] : null;

  return (
    <Panel
      id="act-on-first"
      icon={Target}
      title="Act on first"
      tone="plan"
      description={
        same
          ? `${shown.length === rows?.length ? "Everyone listed" : `The first ${shown.length}`}: ${lower(same)}`
          : "At risk with no action first, then slipping, then 2+ chapters below 40%"
      }
      className="scroll-mt-4"
    >
      {roster ? (
        <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Roster score bands">
          <Tag tone="ok">{roster.summary.urgency_counts.on_track} on track</Tag>
          <Tag tone="warn">{roster.summary.urgency_counts.needs_attention} need attention</Tag>
          <Tag tone="bad">{roster.summary.urgency_counts.at_risk} at risk</Tag>
        </div>
      ) : null}
      {rows === null && error ? (
        <ErrorState what="Could not load the students." onRetry={onRetry} retrying={loading} detail={errorMessage(error)} />
      ) : rows === null ? (
        <div aria-busy="true" className="space-y-2">
          <span role="status" className="sr-only">
            Loading the students
          </span>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : roster && roster.summary.graded === 0 ? (
        <p className="text-dense text-fg-muted">
          No student is graded yet.{" "}
          <Link href={staff.intake()} className={link}>
            Go to Intake
          </Link>
        </p>
      ) : shown.length === 0 ? (
        <p className="text-dense text-fg-muted">
          Nobody needs a first look: no student is at risk, slipping or below 40% in 2+ chapters without an action.
        </p>
      ) : (
        <>
          <ol className="-mt-1 divide-y divide-line-soft">
            {shown.map((r, i) => (
              <li key={`${r.is_demo ? "d" : "r"}:${r.student_ref}`} className="flex items-start gap-2.5 py-2">
                <span
                  aria-hidden
                  className="mt-2.5 grid size-6 shrink-0 place-items-center rounded-full bg-lime text-xs font-bold text-ink-900 sm:mt-0.5 [print-color-adjust:exact]"
                >
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={studentHref(staff, r)} className={cn(nameLink, tapTarget, "max-w-full text-sm")} title={r.student_name}>
                    <span className="line-clamp-2 min-w-0 break-words text-balance">{r.student_name}</span>
                  </Link>
                  <p className="-mt-2 text-xs text-fg-muted sm:mt-0">
                    {r.batch.name}
                    {same ? null : ` · ${lower(reasons[i])}`}
                  </p>
                </div>
                <span className="mt-3 shrink-0 whitespace-nowrap text-dense font-semibold tabular-nums text-heading sm:mt-0">{pctWhole(r.latest?.pct)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-1 border-t border-line-soft pt-2 text-xs text-fg-muted">
            {rows.length === 1 ? "1 student flagged" : `${rows.length} students flagged`}
            {rows.length > SHOWN ? (
              <>
                {" · "}
                <Link href={staff.students()} className={cn(link, tapTarget)}>
                  View all {rows.length}
                </Link>
              </>
            ) : null}
          </p>
        </>
      )}
    </Panel>
  );
}
