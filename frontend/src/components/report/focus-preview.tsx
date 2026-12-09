"use client";

import Link from "next/link";
import { EmptyState, ErrorState, PanelSkeleton, link, tapTarget } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { routes } from "@/lib/routes";
import type { PlanAction } from "@/lib/actions-api";
import type { FocusTopicRow, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtMarks, fmtNumber, fmtPct1 } from "./format";
import { matchPending, usePlanActions } from "./pending-actions";
import { focusRowAction, PlanActionButtons, studyText } from "./plan-action-buttons";

/** Why this chapter is a priority, from this test only: its score now and what it adds. */
function reasonLine(row: FocusTopicRow, target: number): string {
  const subject = row.subject && row.subject !== row.topic ? `${row.subject}, ` : "";
  const evidence = row.low_evidence ? `, from only ${row.n} ${row.n === 1 ? "question" : "questions"}` : "";
  const missed = [
    row.wrong ? `${row.wrong} wrong` : null,
    row.blank ? `${row.blank} skipped` : null,
  ]
    .filter(Boolean)
    .join(" and ");
  return (
    `${subject}now ${fmtMarks(row.score)}/${fmtMarks(row.max_marks)} (${fmtPct1(row.score, row.max_marks)})${evidence}. ` +
    `${missed ? `${missed}; ` : ""}reaching ${fmtNumber(target)}% adds +${fmtMarks(row.gain)} marks.`
  );
}

function PreviewActions({
  row,
  rank,
  chapterLevel,
  result,
  pending,
}: {
  row: FocusTopicRow;
  rank: number;
  chapterLevel: boolean;
  result: Result;
  pending: PlanAction[] | undefined;
}) {
  const draft = focusRowAction(row, chapterLevel, result.submission.id, rank, result.study_plan);
  const kept = matchPending(pending, draft);
  return (
    <PlanActionButtons
      key={kept?.id ?? "new"}
      studentKey={result.submission.student_ref}
      action={kept ? { ...kept, ...draft, reason: kept.reason } : draft}
      keptNote
      className="mt-2"
    />
  );
}

/**
 * The top priorities for final exam preparation from one report, as a short list (no question chips:
 * those live on the report). Each row says why it is a priority and, with `actions`, offers Do it now
 * and Do it later. The caller loads the report through the student-scoped API and passes its state:
 * `result` null with `loading` while it loads, `error` and `onRetry` when it failed.
 */
export function FocusPreview({
  limit = 3,
  actions = true,
  result,
  loading = false,
  error = null,
  onRetry,
  className,
}: {
  limit?: number;
  actions?: boolean;
  result: Result | null;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const data = result;
  const planned = usePlanActions(data?.submission.student_ref ?? "", false);

  if (!data && loading) return <PanelSkeleton rows={limit} label="Loading the priorities" className={className} />;
  if (!data && error) {
    return (
      <ErrorState
        what="Could not load the priorities."
        onRetry={onRetry}
        retrying={loading}
        detail={errorMessage(error)}
        className={className}
      />
    );
  }
  if (!data) {
    return (
      <EmptyState
        className={className}
        title="This report is not ready yet."
        body="Priorities show once the paper is marked."
      />
    );
  }

  const focus = data.focus_topics;
  const target = focus?.target_pct ?? 85;
  const rows = (focus?.rows ?? []).slice(0, limit);
  const more = (focus?.rows.length ?? 0) - rows.length;
  const chapterLevel = focus?.level === "chapter";

  if (!rows.length) {
    return (
      <EmptyState
        className={className}
        title={`Every ${chapterLevel ? "chapter" : "subject"} on this test is at ${fmtNumber(target)}% or above.`}
        body="Keep it there with mixed timed practice. Chapters this test did not cover are not assessed yet."
      />
    );
  }

  return (
    <div className={cn("space-y-3", className)}>
      <ol className="divide-y divide-border-soft">
        {rows.map((row, i) => (
          <li key={row.topic} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 py-3 first:pt-0 last:pb-0">
            <span
              className="mt-px grid size-6 place-items-center rounded-full bg-lime/70 text-xs font-bold text-ok-600 tabular-nums [print-color-adjust:exact]"
              aria-hidden
            >
              {i + 1}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-heading">
                <span className="sr-only">{i + 1}. </span>
                {row.topic}
              </h3>
              <p className="mt-0.5 text-xs text-fg-muted">{reasonLine(row, target)}</p>
              <p className="mt-1.5 text-dense text-fg">{studyText(row.what_to_study, chapterLevel)}</p>
              {actions ? (
                <PreviewActions row={row} rank={i + 1} chapterLevel={chapterLevel} result={data} pending={planned.data?.pending} />
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      <p className="text-dense">
        <Link href={`${routes.student.report(data.submission.id)}#focus`} className={cn(link, tapTarget)}>
          {more > 0 ? `See all ${rows.length + more} on the report` : "Open the report"}
        </Link>
      </p>
    </div>
  );
}
