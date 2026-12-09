"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { actionMeta, bucketOf, overbookedDays, usePlanActions, type PendingBucket } from "@/components/report/pending-actions";
import { fmtDate, todayIst } from "@/components/student/format";
import { ErrorState, Skeleton, Tag, link, tapTarget, type Tone } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

const BUCKET_LABEL: Record<PendingBucket, string> = { overdue: "Overdue", today: "Today", upcoming: "Upcoming" };
/** Neutral pills: a date is information, never an alarm (journey S44). */
const BUCKET_TONE: Record<PendingBucket, Tone> = { overdue: "neutral", today: "info", upcoming: "neutral" };

/**
 * The student's next pending actions for the dashboard's "Due" panel: earliest first (overdue, then
 * today, then upcoming), each with its bucket in words, and a link to the plan where they can be
 * started, marked done or moved. Bare content: the caller supplies the panel.
 */
export function PendingDue({ studentKey, limit = 3, className }: { studentKey: string; limit?: number; className?: string }) {
  const { data, error, loading, reload } = usePlanActions(studentKey, false);
  const [today] = useState(todayIst);

  if (!data && loading) {
    return (
      <div aria-busy="true" className={cn("grid gap-2.5", className)}>
        <span role="status" className="sr-only">
          Loading what is due
        </span>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (!data) {
    return (
      <ErrorState
        className={className}
        what="Could not load your pending actions."
        onRetry={() => void reload()}
        retrying={loading}
        detail={errorMessage(error)}
      />
    );
  }
  if (!data.pending.length) {
    return (
      <div className={className}>
        <p className="text-dense font-semibold text-heading">No pending actions.</p>
        <p className="mt-0.5 text-xs text-fg-muted">Choose Do it later on a priority to plan it for a day.</p>
      </div>
    );
  }
  const shown = data.pending.slice(0, limit);
  const more = data.pending.length - shown.length;
  return (
    <div className={cn("grid min-w-0 gap-2.5", className)}>
      <ul className="divide-y divide-line-soft">
        {shown.map((a) => (
          <li key={a.id} className="py-2.5 first:pt-0 last:pb-0">
            <Tag icon={CalendarDays} tone={BUCKET_TONE[bucketOf(a, today)]}>{BUCKET_LABEL[bucketOf(a, today)]}</Tag>
            <p className="mt-1 line-clamp-2 text-dense font-semibold leading-snug text-heading" title={a.title}>{a.title}</p>
            <p className="mt-0.5 line-clamp-1 text-xs text-fg-muted" title={actionMeta(a)}>{actionMeta(a)}</p>
            {a.reason ? <p className="mt-1 wrap-anywhere text-dense leading-relaxed text-fg-muted">Why later: {a.reason}</p> : null}
          </li>
        ))}
      </ul>
      {overbookedDays(data.pending).map(({ date, hours }) => (
        <p key={date} className="text-xs text-fg-muted">
          {fmtDate(date)}: That day has about {hours} h planned. You can move some to another day.
        </p>
      ))}
      <p className="text-dense">
        <Link href={`${routes.student.plan}#pending-actions`} className={cn(link, tapTarget)}>
          {more > 0 ? `See all ${data.pending.length} on your plan` : "Open your plan"}
        </Link>
      </p>
    </div>
  );
}
