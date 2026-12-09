"use client";

import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { doneFor, fmt1, RankCircle } from "@/components/plan/plan-parts";
import { fmtISTDate } from "@/components/report/format";
import { matchPending } from "@/components/report/pending-actions";
import { focusRowAction, PlanActionButtons, studyText } from "@/components/report/plan-action-buttons";
import { ErrorState, Skeleton, Tag, link } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import type { Result } from "@/lib/types";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { StudentActionState } from "./home-side";

/** The dashboard checklist, using the action lists already loaded by its page. */
export function StudentPlanChecklist({
  result,
  limit = 5,
  actions = true,
  className,
  pending,
  completed,
}: {
  result: Result;
  limit?: number;
  actions?: boolean;
  className?: string;
  pending: StudentActionState;
  completed: StudentActionState;
}) {
  const studentKey = result.submission.student_ref ?? "";
  const focus = result.focus_topics;
  const chapterLevel = focus?.level === "chapter";
  const target = focus?.target_pct ?? 85;
  const rows = (focus?.rows ?? []).slice(0, limit);
  if (!rows.length) {
    return (
      <p className={cn("text-dense text-fg-muted", className)}>
        Every {chapterLevel ? "chapter" : "subject"} on this test is at {Math.round(target)}% or above. Keep it there with mixed timed practice.
      </p>
    );
  }
  return (
    <>
      {completed.data === null && completed.error != null ? (
        <ErrorState
          className="mb-3"
          what="Could not load your completed actions."
          onRetry={() => void completed.reload()}
          retrying={completed.loading}
          detail={errorMessage(completed.error)}
        />
      ) : null}
      {actions && studentKey && pending.data === null && pending.error != null ? (
        <ErrorState
          className="mb-3"
          what="Could not load your pending actions."
          onRetry={() => void pending.reload()}
          retrying={pending.loading}
          detail={errorMessage(pending.error)}
        />
      ) : null}
      <ol className={cn("divide-y divide-line-soft", className)}>
        {rows.map((row, i) => {
          const draft = focusRowAction(row, chapterLevel, result.submission.id, i + 1, result.study_plan);
          const done = doneFor(completed.data ?? undefined, draft.chapter, draft.subject, result.submission.id);
          const kept = matchPending(pending.data ?? undefined, draft);
          const subject = row.subject && row.subject !== row.topic ? `${row.subject} · ` : "";
          const thin = row.low_evidence ? ` · from ${row.n} ${row.n === 1 ? "question" : "questions"}` : "";
          return (
            <li key={row.topic} className="flex gap-2.5 py-3 first:pt-0 last:pb-0 min-[1101px]:py-2.5">
              {completed.data === null ? <Skeleton className="mt-0.5 size-6 shrink-0 rounded-full" /> : <RankCircle rank={i + 1} done={done} className="mt-0.5" />}
              <div className="min-w-0 flex-1">
                <h3 className="max-w-[48ch] wrap-anywhere text-balance text-sm font-bold leading-snug text-heading">
                  <span className="sr-only">Priority {i + 1}{done ? ", done" : ""}: </span>
                  <span aria-hidden>P{i + 1} · </span>
                  {row.topic}
                </h3>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {subject}
                  <span className="whitespace-nowrap tabular-nums">{Math.round(row.mastery)}% now</span> · <span className="whitespace-nowrap tabular-nums">+{fmt1(row.gain)} marks</span> at <span className="whitespace-nowrap tabular-nums">{Math.round(target)}%</span>{thin}
                </p>
                <p className="mt-1 wrap-anywhere text-dense leading-relaxed text-fg">{studyText(row.what_to_study, chapterLevel)}</p>
                {done ? (
                  <Tag tone="ok" icon={CircleCheck} className="mt-1.5">
                    Done
                  </Tag>
                ) : actions && studentKey ? (
                  completed.data === null || pending.data === null ? (
                    <div aria-busy={completed.loading || pending.loading} className="mt-2">
                      <span role="status" className="sr-only">{completed.loading || pending.loading ? "Loading plan action status" : "Plan action status unavailable"}</span>
                      <Skeleton className="h-5 w-40" />
                    </div>
                  ) : kept ? (
                    <p className="mt-2 flex flex-wrap items-center gap-x-1 text-xs text-fg-muted">
                      <span>
                        {kept.due_date ? <>Planned for <time dateTime={kept.due_date} className="whitespace-nowrap tabular-nums">{fmtISTDate(kept.due_date)}</time></> : "Planned without a date"}{"\u00a0·"}
                      </span>
                      <Link href={`${routes.student.plan}#pending-actions`} className={cn(link, "inline-flex min-h-11 items-center whitespace-nowrap sm:min-h-0")}>see Pending Actions</Link>
                    </p>
                  ) : (
                    <PlanActionButtons
                      studentKey={studentKey}
                      action={draft}
                      keptNote
                      className="mt-2"
                    />
                  )
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
