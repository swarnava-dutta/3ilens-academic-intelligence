"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, CircleCheck } from "lucide-react";
import { fmtISTDate } from "@/components/report/format";
import { matchPending, usePlanActions } from "@/components/report/pending-actions";
import { focusRowAction, PlanActionButtons, studyText } from "@/components/report/plan-action-buttons";
import { DataTable, Progress, Tag, link, type DataTableColumn } from "@/components/ui";
import type { PlanAction as StudentAction } from "@/lib/actions-api";
import type { PlanAction, Result, StudyPlan } from "@/lib/types";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { LABELS, todayIst } from "@/components/student/format";

/** Plan step names in the demo's words (the same verbs as the report's focus list). */
export const STEP_LABEL: Record<PlanAction, string> = {
  learn: "Targeted assessment",
  drill: "Targeted practice",
  fix_errors: "Fix errors",
  maintain: "Keep warm",
  none: "No action",
};

const SUBJECT_ORDER = ["physics", "chemistry", "botany", "biology", "zoology"];

/** The subject's colour slot: Physics 1, Chemistry 2, Botany or Biology 3, Zoology 4. */
export function subjectSlot(subject: string | null | undefined): 1 | 2 | 3 | 4 | null {
  const s = (subject ?? "").trim().toLowerCase();
  if (s.startsWith("phys")) return 1;
  if (s.startsWith("chem")) return 2;
  if (s.startsWith("bot") || s.startsWith("bio")) return 3;
  if (s.startsWith("zoo")) return 4;
  return null;
}

/** Literal classes, so Tailwind sees each one. */
const DOT: Record<1 | 2 | 3 | 4, string> = { 1: "bg-series-1", 2: "bg-series-2", 3: "bg-series-3", 4: "bg-series-4" };

/** The CSS colour of a subject (a theme variable), for donut segments and inline swatches. */
export function subjectColor(subject: string | null | undefined): string {
  const slot = subjectSlot(subject);
  return slot ? `series-${slot}` : "series-context";
}

/** A small swatch in the subject's colour (decorative: the subject name sits beside it). */
export function SubjectDot({ subject, className }: { subject: string | null | undefined; className?: string }) {
  const slot = subjectSlot(subject);
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-[3px] [print-color-adjust:exact]", slot ? DOT[slot] : "bg-series-context", className)} />;
}

export function bySubjectOrder(a: string, b: string): number {
  const rank = (s: string) => {
    const i = SUBJECT_ORDER.findIndex((name) => s.toLowerCase().startsWith(name.slice(0, 3)));
    return i < 0 ? SUBJECT_ORDER.length : i;
  };
  return rank(a) - rank(b) || a.localeCompare(b);
}

/** Rank circle of a plan row: light green with the rank, solid green with a tick once done. */
export function RankCircle({ rank, done = false, className }: { rank: number | string; done?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums [print-color-adjust:exact]",
        done ? "bg-plan-done text-primary-foreground" : "bg-plan-rank text-plan-rank-foreground",
        className,
      )}
    >
      {done ? <Check className="size-3.5" strokeWidth={2.5} /> : rank}
    </span>
  );
}

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** True when a completed action of this report covers the chapter (or the subject when there is no chapter). */
export function doneFor(done: StudentAction[] | undefined, chapter: string | null, subject: string | null, submissionId: number): boolean {
  return (done ?? []).some((a) => a.submission_id === submissionId && same(a.chapter, chapter) && (!subject || !a.subject || same(a.subject, subject)));
}

/** A figure to one decimal without a trailing zero: 4, 3.5. */
export function fmt1(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export interface SubjectHours {
  subject: string;
  hours: number;
  share: number;
}

/** This week's planned hours by subject (the plan's allocated hours), in NEET subject order. */
export function subjectHours(plan: StudyPlan): { rows: SubjectHours[]; planned: number; spare: number } {
  const by = new Map<string, number>();
  for (const t of plan.focus) if (t.allocated_hours > 0) by.set(t.subject, (by.get(t.subject) ?? 0) + t.allocated_hours);
  const planned = [...by.values()].reduce((sum, h) => sum + h, 0);
  const rows = [...by]
    .map(([subject, hours]) => ({ subject, hours, share: planned > 0 ? (100 * hours) / planned : 0 }))
    .sort((a, b) => bySubjectOrder(a.subject, b.subject));
  return { rows, planned, spare: Math.max(0, plan.study_hours - planned) };
}

/**
 * Subject, planned hours this week and share of the planned time. No chapter count: the hours follow
 * the plan's own allocation, which can rank chapters differently from the priorities list.
 */
export function StudyTimeTable({ plan, caption = "Planned study hours by subject this week" }: { plan: StudyPlan; caption?: string }) {
  const { rows } = subjectHours(plan);
  const columns: DataTableColumn<SubjectHours>[] = [
    {
      key: "subject",
      header: "Subject",
      cell: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <SubjectDot subject={r.subject} />
          {r.subject}
        </span>
      ),
    },
    { key: "hours", header: "Planned", align: "right", cell: (r) => <span className="whitespace-nowrap font-bold tabular-nums text-success">{fmt1(r.hours)} h</span> },
    {
      key: "share",
      header: "Share",
      label: "Share of the week",
      cell: (r) => (
        <div className="flex min-w-[88px] items-center gap-2">
          <div aria-hidden className="min-w-0 flex-1"><Progress value={r.share} tone="green" /></div>
          <span className="w-9 shrink-0 whitespace-nowrap text-right tabular-nums">{Math.round(r.share)}%</span>
        </div>
      ),
    },
  ];
  return (
    <DataTable
      stack="never"
      dense
      columns={columns}
      rows={rows}
      rowKey={(r) => r.subject}
      caption={caption}
      empty={<p className="text-dense text-fg-muted">No study hours planned this week: every chapter on this paper is at the target.</p>}
    />
  );
}

/**
 * Chapters to spend less time on: the plan's deprioritised list, then the areas kept warm. The reason
 * (low return for the time) is the panel's description; only a kept-warm chapter notes its result.
 */
export function deprioritised(result: Result): { topic: string; note: string | null }[] {
  const out: { topic: string; note: string | null }[] = [];
  // A chapter on the priority list is never also one to drop.
  const seen = new Set((result.focus_topics?.rows ?? []).map((r) => r.topic.trim().toLowerCase()));
  const add = (topic: string, note: string | null) => {
    const k = topic.trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push({ topic, note });
  };
  for (const d of result.study_plan.deprioritised) add(d.topic, null);
  for (const k of result.focus_topics?.keep_warm ?? []) add(k.topic, `already ${Math.round(k.mastery)}%`);
  for (const t of result.study_plan.topics) if (t.quadrant === "no_action") add(t.topic, null);
  return out;
}

/** The deprioritise list as short bullets (the demo's "What to Deprioritize"). */
export function DeprioritiseList({ result, limit = 4, className }: { result: Result; limit?: number; className?: string }) {
  const items = deprioritised(result);
  if (!items.length) {
    return <p className={cn("text-dense text-fg-muted", className)}>Nothing to drop: every chapter on this paper still earns study time.</p>;
  }
  const shown = items.slice(0, limit);
  const remaining = items.slice(shown.length);
  const list = (topics: typeof items) => (
    <ul className="list-disc space-y-1.5 pl-4 text-dense leading-relaxed text-fg marker:text-warning-fill">
      {topics.map((d) => (
        <li key={d.topic} className="wrap-anywhere">
          <span className="font-semibold text-heading">{d.topic}</span>{d.note ? <span className="text-fg-muted"> · {d.note}</span> : null}
        </li>
      ))}
    </ul>
  );
  return (
    <div className={className}>
      {list(shown)}
      {remaining.length ? (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer rounded-control py-3 text-xs font-semibold text-heading underline decoration-kpi-icon/45 underline-offset-2 hover:text-primary sm:min-h-0 sm:py-0">
            Show {remaining.length} more {remaining.length === 1 ? "chapter" : "chapters"}
          </summary>
          <div className="mt-2">{list(remaining)}</div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * The ranked checklist of the latest report's priorities: rank circles (a tick once done), the
 * chapter, why it is a priority and what to study, with Do it now and Do it later on each open row.
 * A row already kept for later shows its date and its own controls (Do it now, Change date); their
 * ids go to `onMatched`, so the page's pending list can leave them out.
 */
export function PlanChecklist({
  result,
  limit = 5,
  actions = true,
  onMatched,
  className,
}: {
  result: Result;
  limit?: number;
  actions?: boolean;
  onMatched?: (ids: number[]) => void;
  className?: string;
}) {
  const studentKey = result.submission.student_ref ?? "";
  const planned = usePlanActions(studentKey, true);
  const [today] = useState(todayIst);
  const focus = result.focus_topics;
  const chapterLevel = focus?.level === "chapter";
  const target = focus?.target_pct ?? 85;
  const rows = (focus?.rows ?? []).slice(0, limit).map((row, i) => {
    const draft = focusRowAction(row, chapterLevel, result.submission.id, i + 1, result.study_plan);
    const done = doneFor(planned.data?.done, draft.chapter, draft.subject, result.submission.id);
    const kept = !done && actions && studentKey ? matchPending(planned.data?.pending, draft) : null;
    return { row, draft, done, kept };
  });
  const matched = rows.flatMap((r) => (r.kept ? [r.kept.id] : [])).join(",");
  useEffect(() => {
    onMatched?.(matched ? matched.split(",").map(Number) : []);
  }, [matched, onMatched]);
  if (!rows.length) {
    return (
      <p className={cn("text-dense text-fg-muted", className)}>
        Every {chapterLevel ? "chapter" : "subject"} on this test is at {Math.round(target)}% or above. Keep it there with mixed timed practice.
      </p>
    );
  }
  return (
    <ol className={cn("divide-y divide-line-soft", className)}>
      {rows.map(({ row, draft, done, kept }, i) => {
        const subject = row.subject && row.subject !== row.topic ? `${row.subject} · ` : "";
        const thin = row.low_evidence ? ` · from ${row.n} ${row.n === 1 ? "question" : "questions"}` : "";
        return (
          <li key={row.topic} className="flex gap-2.5 py-3 first:pt-0 last:pb-0 min-[1101px]:py-2.5">
            <RankCircle rank={i + 1} done={done} className="mt-0.5" />
            <div className="min-w-0 flex-1">
              <h3 className="max-w-[48ch] wrap-anywhere text-balance text-sm font-bold leading-snug text-heading">
                <span className="sr-only">Priority {i + 1}{done ? ", done" : ""}: </span>
                <span aria-hidden>P{i + 1} · </span>
                <Link href={`${routes.student.newTest}?${new URLSearchParams({ kind: "practice", subject: row.subject ?? row.topic, ...(chapterLevel ? { chapter: row.topic } : {}) })}`} className={cn(link, "inline-flex min-h-11 items-center sm:min-h-0")} aria-label={`${LABELS.newTest}: ${row.topic}`}>
                  {row.topic}
                </Link>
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
                kept ? (
                  // Kept for later: its date and controls live here, not again in Pending actions.
                  <div className="mt-2 space-y-1">
                    <p className="text-xs text-fg-muted">
                      {kept.due_date ? (
                        <>
                          {kept.due_date < today ? "Overdue, planned for" : "Planned for"}{" "}
                          <time dateTime={kept.due_date} className="whitespace-nowrap tabular-nums">{fmtISTDate(kept.due_date)}</time>
                        </>
                      ) : "Planned without a date"}
                    </p>
                    <PlanActionButtons key={kept.id} studentKey={studentKey} action={kept} />
                  </div>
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
  );
}
