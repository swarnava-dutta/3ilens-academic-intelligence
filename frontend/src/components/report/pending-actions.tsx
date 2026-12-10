"use client";

import Link from "next/link";
import { ListTodo } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fmtDate, todayIst } from "@/components/students/format";
import { Button, EmptyState, ErrorState, Panel, Skeleton, focusRing, link, tapTarget } from "@/components/ui";
import {
  PLAN_ACTIONS_EVENT,
  getPlanActions,
  type PlanAction,
  type PlanActionDraft,
} from "@/lib/actions-api";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { useAsync } from "@/lib/use-async";
import { KIND_LABEL, PlanActionButtons } from "./plan-action-buttons";

export type PendingBucket = "overdue" | "today" | "upcoming";

/** Overdue (planned before today), today, or upcoming (a later date, or no date). */
export function bucketOf(action: PlanAction, today: string): PendingBucket {
  if (action.due_date && action.due_date < today) return "overdue";
  if (action.due_date === today) return "today";
  return "upcoming";
}

const BUCKETS: { key: PendingBucket; title: string; note: string }[] = [
  { key: "overdue", title: "Overdue", note: "Planned for an earlier day. Start one now or pick a new date." },
  { key: "today", title: "Today", note: "" },
  { key: "upcoming", title: "Upcoming", note: "" },
];

/** "Practice, Optics, planned for 5 Dec 2026": the kind, the chapter and the date, in plain words. */
export function actionMeta(a: PlanAction): string {
  const when = a.due_date ? `planned for ${fmtDate(a.due_date)}` : "no date set";
  return [...actionContext(a), when].filter(Boolean).join(", ");
}

/** `from` ("From <test>, <date>") replaces the stored priority: that ranking belongs to the earlier report. */
function actionContext(a: PlanAction, from?: string | null): (string | null | undefined)[] {
  // Older actions have no stored priority or estimate: say nothing rather than show a default as if set.
  const priority = a.priority ? `${a.priority[0].toUpperCase()}${a.priority.slice(1)} priority` : null;
  const estimate = a.estimate_min ? `about ${a.estimate_min} min` : null;
  return [KIND_LABEL[a.kind], a.chapter ?? a.subject, from ?? priority, estimate];
}

/** Days with more than three hours of estimated pending work. Estimates are planning aids. */
export function overbookedDays(actions: PlanAction[]): { date: string; hours: number }[] {
  const days = new Map<string, number>();
  for (const a of actions) {
    if (a.due_date) days.set(a.due_date, (days.get(a.due_date) ?? 0) + (a.estimate_min ?? (a.kind === "review" ? 20 : 30)));
  }
  return [...days].filter(([, minutes]) => minutes > 180).sort(([a], [b]) => a.localeCompare(b))
    .map(([date, minutes]) => ({ date, hours: Math.round(minutes / 60) }));
}

/** The pending action already kept for this recommendation across reports. */
export function matchPending(pending: PlanAction[] | undefined, draft: PlanActionDraft): PlanAction | null {
  return (
    pending?.find(
      (a) =>
        a.kind === draft.kind &&
        (a.chapter ?? null) === (draft.chapter ?? null) &&
        (a.subject ?? null) === (draft.subject ?? null) &&
        // As on the server: the title counts only when there is no chapter or subject (report titles
        // carry per-report counts).
        (draft.chapter || draft.subject ? true : a.title === draft.title),
    ) ?? null
  );
}

/** Loads the student's pending (and, when asked, completed) actions; reloads on any change on the page. */
export function usePlanActions(studentKey: string, withDone: boolean) {
  const fetcher = useCallback(async () => {
    if (!studentKey) return { pending: [] as PlanAction[], done: [] as PlanAction[] };
    const [pending, done] = await Promise.all([
      getPlanActions(studentKey, "pending"),
      withDone ? getPlanActions(studentKey, "done") : Promise.resolve([] as PlanAction[]),
    ]);
    return { pending, done };
  }, [studentKey, withDone]);
  const state = useAsync(fetcher);
  const { reload } = state;
  useEffect(() => {
    const onChange = () => void reload();
    window.addEventListener(PLAN_ACTIONS_EVENT, onChange);
    return () => window.removeEventListener(PLAN_ACTIONS_EVENT, onChange);
  }, [reload]);
  return state;
}

function ActionDetails({ a, from }: { a: PlanAction; from?: string | null }) {
  return (
    <details className="mt-1">
      <summary className={cn("min-h-11 cursor-pointer rounded-control py-3 text-xs font-medium text-heading sm:min-h-0 sm:py-0", focusRing)}>
        Read full text{a.reason ? " and note" : ""}
      </summary>
      <div className="space-y-1 pb-1">
        <p className="break-words whitespace-pre-wrap text-dense text-fg">{a.title}</p>
        <p className="text-xs text-fg-muted">
          {actionContext(a, from).filter(Boolean).join(" · ")}{" · "}
          {a.due_date ? <>planned for <time dateTime={a.due_date} className="whitespace-nowrap">{fmtDate(a.due_date)}</time></> : "no date set"}
        </p>
        {a.reason ? <p className="break-words whitespace-pre-wrap text-dense text-fg-muted">Why later: {a.reason}</p> : null}
      </div>
    </details>
  );
}

function ActionItem({ a, studentKey, readOnly, from }: { a: PlanAction; studentKey: string; readOnly: boolean; from?: string | null }) {
  return (
    <li className="min-w-0 py-3 first:pt-0 last:pb-0">
      <p title={a.title} className="line-clamp-2 break-words text-sm font-medium text-heading">{a.title}</p>
      <p className="mt-0.5 text-xs text-fg-muted">
        {actionContext(a, from).filter(Boolean).join(" · ")}{" · "}
        {a.due_date ? <>planned for <time dateTime={a.due_date} className="whitespace-nowrap">{fmtDate(a.due_date)}</time></> : "no date set"}
      </p>
      <ActionDetails a={a} from={from} />
      {readOnly ? null : <PlanActionButtons studentKey={studentKey} action={a} className="mt-1" />}
    </li>
  );
}

const DONE_SHOWN = 3;

function CompletedList({ done, studentKey, readOnly }: { done: PlanAction[]; studentKey: string; readOnly: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? done : done.slice(0, DONE_SHOWN);
  return (
    <>
      <ul className="divide-y divide-border-soft">
        {shown.map((a) => (
          <li key={a.id} className="min-w-0 py-2.5 first:pt-0 last:pb-0">
            <p title={a.title} className="line-clamp-2 break-words text-sm font-medium text-heading">{a.title}</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-fg-muted">
              <span className="whitespace-nowrap">
                Done{a.completed_at ? <> <time dateTime={a.completed_at}>{fmtDate(a.completed_at)}</time></> : null}
              </span>
              <span aria-hidden>·</span>
              {a.completion_type === "evidence" ? (
                a.evidence_submission_id != null ? (
                  <Link href={routes.student.report(a.evidence_submission_id)} className={cn(link, tapTarget, "whitespace-nowrap")}>test submitted</Link>
                ) : <span className="whitespace-nowrap">test submitted</span>
              ) : <span className="whitespace-nowrap">marked by you</span>}
            </p>
            <ActionDetails a={a} />
            {a.completion_type !== "evidence" && !readOnly ? <PlanActionButtons studentKey={studentKey} action={a} className="mt-1" /> : null}
          </li>
        ))}
      </ul>
      {done.length > DONE_SHOWN && !all ? (
        <Button variant="quiet" size="sm" className="mt-2 min-h-11 whitespace-nowrap px-0 sm:min-h-9" onClick={() => setAll(true)}>
          View all {done.length} completed
        </Button>
      ) : null}
    </>
  );
}

/**
 * A student's pending actions by date in buckets: Overdue, Today, Upcoming and (with
 * `showCompleted`) Completed. Overdue is worded neutrally ("planned for 5 Dec"), with no red. Each
 * open item has Do it now (practice), Mark done and Change date; `readOnly` (staff) lists them
 * without buttons. Reloads whenever an action changes anywhere on the page. In a white panel by
 * default; `panel={false}` gives the bare list. `hideWhenEmpty` renders nothing once the list has
 * loaded and is empty; a loading or failed list still shows, so its error and retry are never hidden.
 */
export function PendingActions({
  studentKey,
  panel = true,
  hideWhenEmpty = false,
  showCompleted = false,
  readOnly = false,
  title = "Pending Actions",
  className,
  compact = false,
  note = false,
  summary = false,
  excludeIds,
  sourceOf,
}: {
  studentKey: string;
  panel?: boolean;
  hideWhenEmpty?: boolean;
  showCompleted?: boolean;
  readOnly?: boolean;
  title?: string;
  className?: string;
  compact?: boolean;
  /** Show the short test-start explanation once on the Plan page. */
  note?: boolean;
  /** Reports link to the canonical Study Plan instead of repeating its action list. */
  summary?: boolean;
  /** Pending actions shown elsewhere on the page (a Study Plan priority row): left out here. */
  excludeIds?: number[];
  /** "From <test>, <date>" for an action kept from another report, else null. */
  sourceOf?: (a: PlanAction) => string | null;
}) {
  const { data, error, loading, reload } = usePlanActions(studentKey, showCompleted);
  const [today] = useState(todayIst);

  if (summary) return (
    <p id="pending-actions" aria-busy={!data && loading} className={cn("flex flex-wrap items-center gap-x-1 text-sm text-fg-muted", className)}>
      <span>{error && !data ? "Planned actions unavailable" : data ? `Planned for later: ${plural(data.pending.length, "action")}` : "Loading planned actions…"}</span>
      <span aria-hidden>·</span>
      <Link id="more-plan" href={routes.student.plan} className={cn(link, "inline-flex min-h-11 items-center whitespace-nowrap sm:min-h-0")}>Open Study Plan</Link>
    </p>
  );

  const pending = (data?.pending ?? []).filter((a) => !excludeIds?.includes(a.id));
  const elsewhere = (data?.pending.length ?? 0) - pending.length;
  const empty = data !== null && pending.length === 0 && data.done.length === 0;
  if (hideWhenEmpty && empty) return null;

  const groups = BUCKETS.map((b) => ({ ...b, items: pending.filter((a) => bucketOf(a, today) === b.key) }));
  const overdue = groups[0].items.length;
  let body;
  if (!data && loading) {
    body = (
      <div aria-busy="true" className="space-y-2">
        <span role="status" className="sr-only">
          Loading the pending actions
        </span>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  } else if (!data) {
    body = (
      <ErrorState
        what="Could not load the pending actions."
        onRetry={() => void reload()}
        retrying={loading}
        detail={errorMessage(error)}
      />
    );
  } else if (empty && elsewhere) {
    body = <p className="text-dense text-fg-muted">Nothing else is pending. Planned priorities show their date on the plan.</p>;
  } else if (empty) {
    body = (
      <EmptyState
        title="Nothing is pending."
        body={
          readOnly
            ? "Actions the student keeps for later, and ones added to their plan, show here by date."
            : "Choose Do it later on a priority in a report to keep it here with a date."
        }
      />
    );
  } else {
    body = (
      <div className={compact ? "space-y-3" : "space-y-5"}>
        {groups.map((g) =>
          g.items.length ? (
            <section key={g.key} aria-label={`${g.title}: ${g.items.length}`}>
              <h3 className="text-sm font-semibold text-heading">
                {g.title} <span className="font-normal text-fg-muted tabular-nums">{g.items.length}</span>
              </h3>
              {g.note ? <p className="mt-0.5 text-xs text-fg-muted">{g.note}</p> : null}
              {overbookedDays(g.items).map(({ date, hours }) => (
                <p key={date} className="mt-1 text-xs text-fg-muted">
                  <span className="whitespace-nowrap">{fmtDate(date)}:</span> That day has about {hours} h planned. You can move some to another day.
                </p>
              ))}
              <ul className="mt-2 divide-y divide-border-soft">
                {g.items.map((a) => (
                  <ActionItem key={a.id} a={a} studentKey={studentKey} readOnly={readOnly} from={sourceOf?.(a)} />
                ))}
              </ul>
            </section>
          ) : null,
        )}
        {pending.length === 0 ? (
          <p className="text-dense text-fg-muted">{elsewhere ? "Nothing else is pending." : "Nothing is pending."}</p>
        ) : note && !readOnly ? (
          <p className="text-xs text-fg-muted">
            Do it now opens a 10-question test; submitting it completes the action.
          </p>
        ) : null}
        {showCompleted && data.done.length ? (
          <details aria-label={`Completed: ${data.done.length}`} className="border-t border-border-soft pt-3">
            <summary className={cn("min-h-11 cursor-pointer rounded-control py-3 text-sm font-semibold text-heading sm:min-h-0 sm:py-0", focusRing)}>
              Completed <span className="font-normal text-fg-muted tabular-nums">({data.done.length})</span>
            </summary>
            <p className="mt-0.5 mb-2 text-xs text-fg-muted">
              Self-reported completion does not verify mastery; only submitted tests count as assessed practice.
            </p>
            <CompletedList done={data.done} studentKey={studentKey} readOnly={readOnly} />
          </details>
        ) : null}
      </div>
    );
  }

  const description = pending.length
    ? `${plural(pending.length, "action")} by date${overdue ? `, ${overdue} from an earlier day` : ""}.`
    : "Actions kept for later, by date.";
  if (!panel) return <div className={className}>{body}</div>;
  return (
    <Panel id="pending-actions" icon={ListTodo} title={title} description={description} className={className}>
      {body}
    </Panel>
  );
}
