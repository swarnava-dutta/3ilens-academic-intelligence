"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { plural } from "@/lib/format";
import { inlineTap, link, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Cohort } from "@/lib/types";
import type { CohortTab } from "./url";

function names(list: string[], max = 2): string {
  if (!list.length) return "";
  const shown = list.slice(0, max).join(", ");
  return list.length > max ? `${shown} and ${list.length - max} more` : shown;
}

/**
 * What needs doing before the class numbers are complete, as one page-level notice: sheets held
 * for a check, sheets that could not be read, sheets still being read, and reports not released.
 * Each line hides at 0, and the notice hides when nothing needs doing. Amber while a sheet waits
 * for the teacher; otherwise a quiet note.
 */
export function ActionStrip({
  cohort,
  notReleasedHref,
  onReveal,
  onPickPaper,
}: {
  cohort: Cohort;
  notReleasedHref: string;
  onReveal: (tab: CohortTab) => void;
  onPickPaper?: () => void;
}) {
  const staff = useStaffRoutes();
  const held = cohort.excluded?.review ?? [];
  const failed = cohort.excluded?.failed ?? [];
  const reading = cohort.processing ?? 0;
  const provisional = cohort.release_counts?.provisional ?? 0;
  const allPapers = cohort.scope?.mode === "all" && cohort.scope.students > 0;
  if (!held.length && !failed.length && !reading && !provisional && !allPapers) return null;
  const tone = failed.length ? "bad" : held.length ? "warn" : "info";

  return (
    <Notice tone={tone} className="[&_a]:inline! [&_a]:min-h-0! [&_button]:min-h-0!">
      <ul aria-label="Scope and next steps" className="space-y-2">
        {allPapers ? (
          <li>
            Pick one paper to see marks, question analysis and the change since the last paper.{" "}
            {onPickPaper ? <button type="button" onClick={onPickPaper} className={cn(link, inlineTap, "whitespace-nowrap")}>Pick a paper</button> : null}
          </li>
        ) : null}
        {failed.length ? (
          <li>
            {plural(failed.length, "sheet")} could not be read ({names(failed)}).{" "}
            <Link href={staff.intake()} className={cn(link, inlineTap, "whitespace-nowrap")}>
              Retry in Intake
            </Link>
          </li>
        ) : null}
        {held.length ? (
          <li>
            {plural(held.length, "sheet")} held for your check ({names(held)}), not counted yet.{" "}
            <Link href={staff.intake()} className={cn(link, inlineTap, "whitespace-nowrap")}>
              Check in Intake
            </Link>
          </li>
        ) : null}
        {reading ? (
          <li>{plural(reading, "sheet")} still being read. This page updates on its own.</li>
        ) : null}
        {provisional ? (
          <li>
            {provisional === 1 ? "1 report is" : `${provisional} reports are`} not released to students yet.{" "}
            <Link href={notReleasedHref} scroll={false} onClick={() => onReveal("students")} className={cn(link, inlineTap, "whitespace-nowrap")}>
              Review and release
            </Link>
          </li>
        ) : null}
      </ul>
    </Notice>
  );
}
