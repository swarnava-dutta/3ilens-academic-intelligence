"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Ban, CalendarDays, Clock, FileText, ListChecks, Target } from "lucide-react";
import { fmtISTDate, plannedMinutesText } from "@/components/report/format";
import { PendingActions } from "@/components/report/pending-actions";
import { assessConfidence } from "@/components/student/confidence";
import { useMe } from "@/components/student/use-student";
import { DataTable, EmptyState, ErrorState, KpiBand, Notice, Panel, PanelSkeleton, btn, link, type DataTableColumn } from "@/components/ui";
import type { PlanAction } from "@/lib/actions-api";
import { errorMessage } from "@/lib/api";
import { getMyResult } from "@/lib/me-api";
import { routes } from "@/lib/routes";
import { getMyHistory, type StudentIdentity } from "@/lib/student-api";
import type { CalendarActivity, HistoryEntry, Result, StudyPlan } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { LABELS, fmtDate, latestPair, papersOnly, testName, todayIst } from "@/components/student/format";
import { DeprioritiseList, PlanChecklist, StudyTimeTable, fmt1, subjectHours } from "./plan-parts";

/** Evidence older than this is described as "Last assessed on …" with a retest suggested. */
const DATED_DAYS = 30;

const PLAN_DESCRIPTION = "Work from the top. Practise each priority, or record a review when you have completed it.";

const ACTIVITY: Record<CalendarActivity, string> = {
  learn: "practice",
  drill: "timed drill",
  fix_errors: "redo errors",
  review: "keep warm",
  checkpoint: "checkpoint test",
};

/** "Wed 9 Dec" in IST from an ISO date. */
function dayName(iso: string | null, n: number): string {
  if (!iso) return `Day ${n}`;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return `Day ${n}`;
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" }).format(d);
}

/**
 * This week's study blocks as one row a day: the day, its minutes, then each chapter with its time
 * and kind of work (blocks on the same chapter and kind are added up). The engine's own block notes
 * stay on the report.
 */
function WeekTable({ plan }: { plan: StudyPlan }) {
  const days = plan.weekly_calendar.filter((d) => d.blocks.length).map((d) => {
    const merged = new Map<string, { topic: string; activity: CalendarActivity; minutes: number }>();
    for (const b of d.blocks) {
      const k = `${b.topic}|${b.activity}`;
      const m = merged.get(k);
      if (m) m.minutes += b.minutes;
      else merged.set(k, { topic: b.topic, activity: b.activity, minutes: b.minutes });
    }
    return { day: d.day, date: d.date, minutes: d.blocks.reduce((t, b) => t + b.minutes, 0), blocks: [...merged.values()] };
  });
  const columns: DataTableColumn<(typeof days)[number]>[] = [
    { key: "day", header: "Day", cell: (d) => dayName(d.date, d.day), className: "align-top sm:whitespace-nowrap" },
    { key: "minutes", header: "Minutes", align: "right", cell: (d) => <span className="whitespace-nowrap tabular-nums">{d.minutes} min</span>, className: "align-top" },
    {
      key: "chapters",
      header: "Chapters",
      cell: (d) => (
        <ul className="space-y-1">
          {d.blocks.map((m) => (
            <li key={`${m.topic}-${m.activity}`} className="wrap-anywhere">
              {m.topic} <span className="text-fg-muted">({ACTIVITY[m.activity] ?? m.activity}, <span className="whitespace-nowrap tabular-nums">{m.minutes} min</span>)</span>
            </li>
          ))}
        </ul>
      ),
      className: "align-top",
    },
  ];
  return (
    <div>
      <DataTable dense columns={columns} rows={days.slice(0, 5)} rowKey={(d) => d.day} caption="Study blocks this week, by day" />
      {days.length > 5 ? (
        <details className="mt-2.5">
          <summary className={cn(link, "min-h-11 cursor-pointer py-3 text-xs sm:min-h-0 sm:py-0")}>
            View all {days.length} days
          </summary>
          <div className="mt-2.5">
            <DataTable dense columns={columns} rows={days.slice(5)} rowKey={(d) => d.day} caption="Remaining study blocks this week, by day" />
          </div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * The paper the plan stands on (the same as the dashboard and progress: the latest full paper, else
 * the latest complete one; oral checks are not a paper), its report and the graded history.
 */
async function latestReport(
  me: StudentIdentity,
): Promise<{ history: HistoryEntry[]; entry: HistoryEntry; result: Result | null; ageDays: number; partialOnly: boolean } | null> {
  const history = await getMyHistory(me);
  const entry = latestPair(history).latest;
  const last = papersOnly(history).at(-1);
  if (!entry && last) return { history, entry: last, result: null, ageDays: 0, partialOnly: true };
  if (!entry) return null;
  const res = await getMyResult(entry.submission_id);
  const result = res.kind === "ready" ? res.result : null;
  const assessed = result?.report_meta.executed_at || entry.date;
  return { history, entry, result, ageDays: Math.floor((Date.now() - Date.parse(assessed)) / 86_400_000), partialOnly: false };
}

/** Pending actions in a panel of the page's own look (the list itself is the shared one). */
function PendingPanel({ studentKey, className, excludeIds, sourceOf }: {
  studentKey: string;
  className?: string;
  excludeIds?: number[];
  sourceOf?: (a: PlanAction) => string | null;
}) {
  return (
    <Panel id="pending-actions" icon={ListChecks} title={LABELS.pending} description="Kept for later, by date." className={cn("scroll-mt-[calc(var(--shell-top)+1rem)]", className)}>
      <PendingActions studentKey={studentKey} panel={false} showCompleted note excludeIds={excludeIds} sourceOf={sourceOf} />
    </Panel>
  );
}

/**
 * The student's plan in the demo's Study Plan look: weekly hours by subject, the ranked checklist of
 * priorities from the latest marked paper (a tick once done, Do it now / Do it later on the rest), this
 * week's study blocks, what to deprioritise and the pending actions by date. Built only from the
 * student's own reports; with none yet it says how to get one and shows no figures.
 */
export function StudentPlan() {
  const me = useMe();
  const key = me.studentKey ?? "";
  const fetcher = useCallback(() => latestReport(me), [me]);
  const { data, error, loading, reload } = useAsync(fetcher);
  const [today] = useState(todayIst);
  // Pending actions already shown on a priority row (with their controls) are left out of the list.
  const [onRows, setOnRows] = useState<number[]>([]);

  if (data === null && loading) return <PanelSkeleton rows={4} label="Loading your plan" />;
  if (data === null && error) return <ErrorState what="Could not load your study plan." onRetry={() => void reload()} retrying={loading} detail={errorMessage(error)} />;
  if (!data || !data.result) {
    return (
      <div className="space-y-3">
        <Panel icon={Target} title={LABELS.priorities} description={PLAN_DESCRIPTION} tone="plan">
          <EmptyState
            title={data?.partialOnly ? "Take a full test to build your plan." : data ? "Your latest paper is not marked yet." : "No plan yet."}
            body={
              data?.partialOnly
                ? "Your tests so far were incomplete attempts. A plan is built from a test with at least half of it answered."
                : data
                  ? "The plan is built from it once its report is ready."
                  : "A plan is built from your first marked test or uploaded paper: what to practise first, and when."
            }
            action={
              data?.partialOnly ? (
                <Link href={`${routes.student.newTest}?kind=mock`} className={btn.primary}>
                  {LABELS.newTest}
                </Link>
              ) : data ? (
                <Link href={routes.student.report(data.entry.submission_id)} className={btn.primary}>
                  See where it is
                </Link>
              ) : (
                <>
                  <Link href={`${routes.student.newTest}?kind=mock`} className={btn.primary}>
                    {LABELS.newTest}
                  </Link>
                  <Link href={`${routes.student.upload}#upload`} className={btn.secondary}>
                    {LABELS.upload}
                  </Link>
                </>
              )
            }
          />
        </Panel>
        {key ? <PendingPanel studentKey={key} /> : null}
      </div>
    );
  }

  const { history, entry, result, ageDays: age } = data;
  const plan = result.study_plan;
  const assessed = result.report_meta.executed_at || entry.date;
  const counts = result.outcome_counts;
  const answered = counts.attempted ?? Math.max(0, counts.full + counts.partial + counts.zero - (counts.bonus ?? 0));
  const scorable = counts.total_questions - (counts.bonus ?? 0);
  // The same evidence rule as the dashboard and Performance Trend.
  const confidence = assessConfidence(history, result, today);
  const limited = confidence?.level === "Limited";
  const hasWeek = !limited && plan.weekly_calendar.some((d) => d.blocks.length);
  const test = testName(entry.rubric_name);
  const focusRows = result.focus_topics?.rows ?? [];
  const { spare } = subjectHours(plan);
  const sourceOf = (a: PlanAction): string | null => {
    if (a.submission_id == null || a.submission_id === entry.submission_id) return null;
    const from = history.find((h) => h.submission_id === a.submission_id);
    return from ? `From ${testName(from.rubric_name)}, ${fmtDate(from.date)}` : "From an earlier report";
  };

  return (
    <div className="space-y-3">
      {limited ? (
        <Notice tone="info" action={<Link href={`${routes.student.newTest}?kind=mock`} className={cn(link, "whitespace-nowrap")}>{LABELS.newTest}</Link>}>
          Confidence in assessment: Limited.{answered < scorable ? ` You answered ${answered} of ${scorable} questions.` : ""} {confidence.next}
        </Notice>
      ) : null}
      {!limited && age > DATED_DAYS ? (
        <Notice tone="info" action={<Link href={`${routes.student.newTest}?kind=mock`} className={cn(link, "whitespace-nowrap")}>{LABELS.newTest}</Link>}>
          Last assessed on {fmtISTDate(assessed)}. A new test brings these priorities up to date.
        </Notice>
      ) : null}

      <KpiBand
        label="Study plan summary"
        items={[
          { label: LABELS.studyTime, value: fmt1(plan.study_hours), unit: <span>h</span>, caption: "Available each week", icon: Clock },
          { label: LABELS.priorities, value: focusRows.length, caption: "Ranked by marks you can gain", icon: Target },
          { label: "Last assessed", value: <span className="text-lg">{fmtISTDate(assessed)}</span>, caption: <span className="line-clamp-2" title={entry.rubric_name}>{test}</span>, icon: FileText },
        ]}
      />

      <div className="grid min-w-0 gap-3">
        <Panel icon={Clock} title="Study time optimization" description="Planned hours this week, by subject.">
          <StudyTimeTable plan={plan} />
          <p className="mt-2.5 max-w-prose text-xs text-fg-muted">
            {spare >= 0.5 ? <><span className="whitespace-nowrap tabular-nums">{fmt1(spare)} h left free</span> · </> : null}
            Illustrative: hours are planning aids from your latest test.
          </p>
        </Panel>

        <Panel
          icon={Target}
          title={LABELS.priorities}
          tone="plan"
          description={PLAN_DESCRIPTION}
        >
          <PlanChecklist result={result} limit={5} onMatched={setOnRows} />
          <p className="mt-3 text-dense">
            <Link href={`${routes.student.report(result.submission.id)}#focus`} className={link}>
              See every priority on the report
            </Link>
          </p>
        </Panel>

        <div aria-label="What to drop and what is pending" className="grid min-w-0 items-start gap-3 min-[701px]:grid-cols-2">
          <div className="grid min-w-0 content-start gap-3">
            <Panel icon={Ban} title="What to deprioritize" description="Low return for the time." tone="warn">
              <DeprioritiseList result={result} limit={5} />
            </Panel>

            {/* No blocks: the notice at the top (limited evidence) or the plan above already says why. */}
            {hasWeek ? (
              <Panel icon={CalendarDays} title="This week" description={`About ${plannedMinutesText(plan.planned_minutes_total ?? 0)} · from your latest report`}>
                <WeekTable plan={plan} />
                <Notice tone="info" className="mt-3">
                  Minutes weigh each chapter&apos;s share of NEET marks, so they can differ from your priorities. Change dates on pending actions; the week follows your test.
                </Notice>
              </Panel>
            ) : null}
          </div>
          {key ? <PendingPanel studentKey={key} excludeIds={onRows} sourceOf={sourceOf} /> : null}
        </div>
      </div>
    </div>
  );
}
