"use client";

import { BadgeCheck, CalendarClock, ChevronRight, ClipboardCheck, FilePen, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useStaffRoutes } from "@/components/shell/staff-area";
import { Panel, Progress, Skeleton, btn, focusRing } from "@/components/ui";
import { isReadyToRelease, needsTeacher } from "@/components/workspace/format";
import { getSubmissions } from "@/lib/api";
import { getTests } from "@/lib/tests-api";
import type { Submission, TestSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtDay } from "@/components/students/format";

export function facultyToday(tests: TestSummary[], submissions: Submission[], batchId: number | null) {
  const scoped = submissions.filter((sheet) => batchId === null || sheet.batch_id === batchId);
  const due = tests.flatMap((test) => (test.assignments ?? [])
    .filter((assignment) => batchId === null || assignment.batch_id === batchId || assignment.target === "students")
    .filter((assignment) => assignment.eligible == null || (assignment.submitted ?? 0) < assignment.eligible)
    .map((assignment) => ({ test, assignment })))
    .sort((a, b) => a.assignment.due_date.localeCompare(b.assignment.due_date) || a.assignment.id - b.assignment.id);
  return {
    drafts: tests.filter((test) => test.origin === "staff" && test.status === "draft").length,
    checks: scoped.filter(needsTeacher).length,
    // The Intake queue's "Ready to release" tab, so both places show the same number.
    ready: scoped.filter(isReadyToRelease).length,
    due,
  };
}

// w-full: the Dashboard's phone rule turns every link inline-flex, which would shrink a tile to its text.
const tile = (warn: boolean) => cn(
  "flex min-h-11 h-full w-full items-center gap-3 rounded-control border px-3 py-2.5 text-heading transition-colors duration-150 ease-out hover:bg-canvas",
  warn ? "border-panel-warn-border bg-panel-warn" : "border-line",
  focusRing,
);

/** One start-of-day action: icon, count and what it counts (warn while there is work, "All clear" at 0). */
function CountTile({ href, Icon, count, one, many, clear }: { href: string; Icon: LucideIcon; count: number; one: string; many: string; clear: string }) {
  const warn = count > 0;
  return <Link href={href} className={tile(warn)}>
    <Icon className={cn("size-5 shrink-0", warn ? "text-warning" : "text-fg-muted")} strokeWidth={1.75} aria-hidden />
    <div className="min-w-0 flex-1">
      {warn ? <>
        <span className="block text-figure tabular-nums text-heading">{count}</span>{" "}
        <span className="block break-words text-dense text-heading">{count === 1 ? one : many}</span>
      </> : <>
        <span className="block text-dense font-semibold text-fg-muted">All clear</span>{" "}
        <span className="block break-words text-dense text-fg-muted">{clear}</span>
      </>}
    </div>
    <ChevronRight className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
  </Link>;
}

export function TodayRow({ batchId, refreshKey, scopeLabel }: { batchId: number | null; refreshKey?: string | null; scopeLabel?: string }) {
  const staff = useStaffRoutes();
  const [attempt, setAttempt] = useState(0);
  const key = `${batchId}|${refreshKey}|${attempt}`;
  const [loaded, setLoaded] = useState<{ key: string; tests: TestSummary[] | null; sheets: Submission[] | null; error: string | null } | null>(null);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    let cancelled = false;
    let loading = false;
    const load = () => {
      if (loading) return;
      loading = true;
      void Promise.allSettled([getTests({ origin: "staff" }), getSubmissions({ batch_id: batchId })]).then(([tests, sheets]) => {
        if (cancelled) return;
        setLoaded({ key, tests: tests.status === "fulfilled" ? tests.value : null, sheets: sheets.status === "fulfilled" ? sheets.value : null,
          error: tests.status === "rejected" ? "Could not load tests." : sheets.status === "rejected" ? "Could not load sheets." : null });
      }).finally(() => { loading = false; });
    };
    const onWake = () => { if (document.visibilityState === "visible") load(); };
    load();
    const timer = window.setInterval(onWake, 60_000);
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener("focus", onWake); document.removeEventListener("visibilitychange", onWake); };
  }, [batchId, key]);
  const current = loaded?.key === key ? loaded : null;
  const counts = current ? facultyToday(current.tests ?? [], current.sheets ?? [], batchId) : null;
  const next = counts?.due[0];
  const eligible = next ? next.assignment.eligible ?? next.assignment.student_emails?.length ?? null : null;
  const submitted = next?.assignment.submitted ?? 0;
  const tiles = !current || !counts ? null : [
    current.tests ? <CountTile key="drafts" href={staff.tests} Icon={FilePen} count={counts.drafts} one="draft to approve" many="drafts to approve" clear="No drafts to approve" /> : null,
    current.tests ? (next ? <Link key="due" href={staff.test(next.test.id)} className={tile(false)}>
      <CalendarClock className="size-5 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
      <div className="min-w-0 flex-1">
        <span className="block truncate text-dense font-semibold text-heading" title={next.test.title}>{next.test.title}</span>{" "}
        <span className="block text-xs tabular-nums text-fg-muted">Due {fmtDay(next.assignment.due_date)} · {eligible !== null ? `${submitted} of ${eligible}` : submitted} submitted</span>
        {eligible ? <div aria-hidden className="mt-1.5"><Progress value={submitted} max={eligible} /></div> : null}
      </div>
      <ChevronRight className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
    </Link> : <CountTile key="due" href={staff.tests} Icon={CalendarClock} count={0} one="" many="" clear="No test due" />) : null,
    current.sheets ? <CountTile key="checks" href={`${staff.intake({ status: "HUMAN_REVIEW_REQUIRED", batch_id: batchId })}#queue-review`} Icon={ClipboardCheck}
      count={counts.checks} one="sheet needs your check" many="sheets need your check" clear="No sheet needs your check" /> : null,
    current.sheets ? <CountTile key="ready" href={`${staff.intake({ status: "COMPLETED", batch_id: batchId })}#queue-completed`} Icon={BadgeCheck}
      count={counts.ready} one="report ready to release" many="reports ready to release" clear="No report waiting to be released" /> : null,
  ].filter(Boolean);
  return <Panel icon={CalendarClock} title="Today" description={scopeLabel} action={counts && counts.due.length > 1 ? <Link href={staff.tests} className={cn(btn.quiet, "min-h-11 whitespace-nowrap")}>View all tests</Link> : undefined}>
    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {tiles ? tiles.map((item, index) => <li key={index} className="min-w-0">{item}</li>)
        : [0, 1, 2, 3].map((index) => <li key={index} className="min-w-0"><Skeleton className="h-[74px] w-full" /></li>)}
    </ul>
    {current?.error ? <p role="status" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-fg-muted">{current.error} <button type="button" onClick={retry} className={cn(btn.quiet, "min-h-11")}>Retry</button></p> : null}
  </Panel>;
}
