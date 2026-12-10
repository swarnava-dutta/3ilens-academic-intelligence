"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { plural } from "@/lib/format";
import { inlineTap, link, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Cohort } from "@/lib/types";

function names(list: string[], max = 2): string {
  const shown = list.slice(0, max).join(", ");
  return list.length > max ? `${shown} and ${list.length - max} more` : shown;
}

export function ActionStrip({ cohort }: { cohort: Cohort }) {
  const staff = useStaffRoutes();
  const held = cohort.excluded?.review ?? [];
  const failed = cohort.excluded?.failed ?? [];
  const reading = cohort.processing ?? 0;
  if (!held.length && !failed.length && !reading) return null;
  const intake = staff.intake({ batch_id: cohort.scope?.batch_id });
  return (
    <Notice tone={failed.length ? "bad" : held.length ? "warn" : "info"}>
      <ul aria-label="Processing notes" className="space-y-2">
        {failed.length ? <li>
          {plural(failed.length, "sheet")} could not be read ({names(failed)}).{" "}
          <Link href={intake} className={cn(link, inlineTap, "whitespace-nowrap")}>Retry in Intake</Link>
        </li> : null}
        {held.length ? <li>
          {plural(held.length, "sheet")} need your check ({names(held)}) and are not counted yet.{" "}
          <Link href={intake} className={cn(link, inlineTap, "whitespace-nowrap")}>Open Intake & review</Link>
        </li> : null}
        {reading ? <li>{plural(reading, "sheet")} still being read. This page updates on its own.</li> : null}
      </ul>
    </Notice>
  );
}
