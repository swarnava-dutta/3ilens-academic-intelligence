"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { ChartPie, Gauge, ChartNoAxesColumn, Layers, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { DataTable, Donut, Histogram, LineChart } from "@/components/charts";
import { EmptyState, link, nameLink, Notice, Panel, Tag, td, th, tr } from "@/components/ui";
import { pct1, plural } from "@/lib/format";
import type { Cohort } from "@/lib/types";
import { cn } from "@/lib/utils";
import { RevealLink } from "./action-cards";
import {
  BINS,
  binOf,
  dayMonth,
  formatNumber,
  lost,
  reportHref,
  RETEACH_LINE,
  changeText,
  signed1,
  subjectFill,
} from "./format";
import { MIN_SPREAD_N } from "./headline";
import type { CohortTab, ParamPatch } from "./url";

/**
 * Where the batch stands: the urgency split as a ring with the rule in words, and under 5 students
 * the top and lowest score (from 5, the score distribution has its own panel).
 */
export function ScoreSpread({
  cohort,
  className,
}: {
  cohort: Cohort;
  href?: (patch: ParamPatch) => string;
  onReveal?: (tab: CohortTab) => void;
  className?: string;
}) {
  const staff = useStaffRoutes();
  const scope = cohort.scope;
  const head = cohort.headline;
  const counts = cohort.urgency_counts;
  const n = scope?.students ?? 0;
  return (
    <Panel icon={Gauge}
      id="score-spread"
      className={cn("scroll-mt-4", className)}
      title="Class Position"
      description="At Risk · Needs Attention · On Track"
    >
      <Donut
        centerValue={String(n)}
        centerLabel={n === 1 ? "student" : "students"}
        label={`${counts.at_risk} at risk, ${counts.needs_attention} need attention and ${counts.on_track} on track, of ${plural(n, "student")}.`}
        segments={[
          { label: "At risk", value: counts.at_risk, tone: "critical" },
          {
            label: "Needs attention",
            value: counts.needs_attention,
            tone: "warning",
          },
          { label: "On track", value: counts.on_track, tone: "good" },
        ]}
      />
      <Notice className="mt-3">Under 55% at risk, under 70% needs attention; one level worse with 2 or more chapters under 40%.</Notice>

      {n > 1 && n < MIN_SPREAD_N && head ? (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 border-t border-line-soft pt-3">
          {[
            ["Top score", head.top_pct, head.top_student, head.top_submission_id],
            ["Lowest score", head.lowest_pct ?? null, head.lowest_student ?? null, head.lowest_submission_id ?? null],
          ].map(([labelText, value, who, id]) => (
            <div key={String(labelText)} className="min-w-0">
              <dt className="text-xs text-fg-muted">{labelText}</dt>
              <dd className="text-figure tabular-nums text-heading">
                {formatNumber(value as number | null, 1)}
                <span className="ml-0.5 text-sm font-normal text-fg-muted">%</span>
              </dd>
              {who ? (
                <dd className="truncate text-dense">
                  {typeof id === "number" ? (
                    <Link href={reportHref(staff, id)} className={cn(nameLink, "font-normal")}>
                      {String(who)}
                    </Link>
                  ) : (
                    String(who)
                  )}
                </dd>
              ) : null}
            </div>
          ))}
        </dl>
      ) : null}
    </Panel>
  );
}

/** Students per score band (from 5 students), with the median band marked. */
export function DistributionPanel({ cohort, className }: { cohort: Cohort; className?: string }) {
  const n = cohort.scope?.students ?? 0;
  const bins = (cohort.score_distribution ?? []).map((b) => b.count);
  if (n < MIN_SPREAD_N || bins.length !== BINS.length) return null;
  const head = cohort.headline;
  const median = head?.median_pct ?? null;
  const total = cohort.scope?.mode === "sitting" ? (head?.total_marks ?? null) : null;
  const marks = (pct: number) => formatNumber((pct / 100) * (total ?? 0));
  const rows = BINS.map((b, i) => ({ label: b.label, count: bins[i] ?? 0 }));
  return (
    <Panel icon={ChartNoAxesColumn}
      id="distribution"
      className={cn("scroll-mt-4", className)}
      title="Score Distribution"
      description={`Students per score band${median !== null ? ` · Median ${pct1(median)} marked` : ""}`}
    >
      <div className="space-y-2">
        <Histogram
          bins={rows}
          markerIndex={median !== null ? binOf(median) : undefined}
          markerLabel={median !== null ? `median ${pct1(median)}` : undefined}
        />
        <DataTable
          table={{
            columns: total ? ["Score band", "Marks", "Students"] : ["Score band", "Students"],
            rows: rows.map((b, i) =>
              total
                ? [
                    b.label,
                    i === BINS.length - 1
                      ? `${marks(BINS[i].lo)} to ${formatNumber(total)}`
                      : `${marks(BINS[i].lo)} to under ${marks(BINS[i].hi)}`,
                    b.count,
                  ]
                : [b.label, b.count],
            ),
          }}
        />
      </div>
    </Panel>
  );
}

/** Class mean per subject, each bar in its subject colour, with the chapters below the line. */
export function SubjectPanel({ cohort, className }: { cohort: Cohort; className?: string }) {
  const [all, setAll] = useState(false);
  const subjects = cohort.subjects ?? [];
  if (!subjects.length) return null;
  const prev = cohort.scope?.mode === "sitting" ? (cohort.previous?.short_name ?? null) : null;
  const chapters = (cohort.chapters ?? []).filter((c) => !c.subject_level);
  const n = cohort.scope?.students ?? 0;
  return (
    <Panel icon={Layers}
      id="subjects"
      className={cn("scroll-mt-4", className)}
      title="Subject Performance"
      action={subjects.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>{all ? "Show Fewer" : "View All"}</button> : null}
      description={
        n > 0 && n < 3
          ? `Individual evidence · ${RETEACH_LINE}% re-teach line`
          : `Class mean by subject · ${RETEACH_LINE}% re-teach line`
      }
    >
      {n > 0 && n < 3 ? <Notice className="mb-3">{n === 1 ? "One student sat this paper; these are that student's marks." : "Two students sat this paper; these are their marks."} This is limited evidence for a class summary.</Notice> : null}
      <ul className="divide-y divide-line-soft">
        {(all ? subjects : subjects.slice(0, 5)).map((s) => {
          const mine = chapters.filter((c) => (c.subject || "Other") === s.subject);
          const below = mine.filter((c) => c.mean < RETEACH_LINE).length;
          return (
            <li key={s.subject} className="py-2.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="min-w-0 text-sm font-medium text-heading">{s.subject}</span>
                <span className="flex flex-wrap items-center justify-end gap-2 text-sm tabular-nums">
                  <span className="whitespace-nowrap font-medium text-heading">{pct1(s.mean)}</span>
                  <Tag tone={s.mean < RETEACH_LINE ? "warn" : "ok"}>{s.mean < RETEACH_LINE ? "Focus" : "Keep Warm"}</Tag>
                  {prev && s.change !== null ? (
                    <span className={cn("ml-2 text-xs", changeText(s.change))}>
                      {signed1(s.change)} pts since {prev}
                    </span>
                  ) : null}
                </span>
              </div>
              <span
                role="img"
                aria-label={`${s.subject}: class mean ${pct1(s.mean)}`}
                className="relative mt-1.5 block h-3 rounded-tag bg-line-soft"
              >
                <span
                  className={cn("block h-full rounded-tag", subjectFill(s.subject))}
                  style={{ width: `${Math.min(100, Math.max(0, s.mean))}%` }}
                />
                <span
                  className="absolute -top-1 -bottom-1 w-px bg-fg-muted"
                  style={{ left: `${RETEACH_LINE}%` }}
                  aria-hidden
                />
              </span>
              {mine.length ? (
                <p className="mt-1 text-xs tabular-nums text-fg-muted">
                  {below} of {plural(mine.length, "chapter")} below {RETEACH_LINE}%
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** Right, wrong and blank across the batch's multiple-choice answers, and where marks were lost. */
export function AnswersPanel({
  cohort,
  href,
  onReveal,
  className,
}: {
  cohort: Cohort;
  href: (patch: ParamPatch) => string;
  onReveal: (tab: CohortTab) => void;
  className?: string;
}) {
  const attempt = cohort.attempt ?? null;
  if (!attempt) return null;
  const right = attempt.right;
  const topLost = [...attempt.by_topic]
    .filter((t) => t.negative_marks > 0)
    .sort((a, b) => b.negative_marks - a.negative_marks || a.topic.localeCompare(b.topic))
    .slice(0, 3);
  const bonus = attempt.bonus_answers ?? 0;
  return (
    <Panel icon={ChartPie}
      id="answers"
      className={cn("scroll-mt-4", className)}
      title="Answer Outcomes"
      action={
        <RevealLink href={href({ tab: "behaviour" })} tab="behaviour" onReveal={onReveal}>
          Exam behaviour
        </RevealLink>
      }
    >
      <Donut
        centerValue={formatNumber(attempt.mcq_answers, 0)}
        centerLabel="answers"
        label={`${right} right, ${attempt.wrong} wrong and ${attempt.blanks} left blank, of ${formatNumber(attempt.mcq_answers, 0)} answers.`}
        segments={[
          { label: "Right", value: right, tone: "good" },
          {
            label: "Wrong, −1 mark each",
            value: attempt.wrong,
            tone: "critical",
          },
          { label: "Left blank", value: attempt.blanks, tone: "blank" },
        ]}
      />
      {topLost.length ? (
        <div className="mt-4 border-t border-line-soft pt-3">
          <h3 className="text-sm font-semibold text-heading">Most marks lost</h3>
          <ul className="mt-1 divide-y divide-line-soft text-dense">
            {topLost.map((t) => (
              <li key={t.topic} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="min-w-0 truncate text-heading" title={t.topic}>
                  {t.topic}
                </span>
                <span className="shrink-0 tabular-nums text-heading">{lost(t.negative_marks)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {bonus || attempt.students > 1 ? (
        <p className="mt-3 text-xs text-fg-muted">
          {attempt.students > 1 ? `Multiple-choice answers of ${plural(attempt.students, "student")}. ` : ""}
          {bonus ? `${plural(bonus, "answer")} to bonus questions left out.` : ""}
        </p>
      ) : null}
    </Panel>
  );
}

/**
 * Since the last test: the batch's class average test by test (two class tests or more), else the
 * students who sat a comparable earlier test, each with their change.
 */
export function ProgressPanel({
  cohort,
  href,
  onReveal,
  className,
}: {
  cohort: Cohort;
  href: (patch: ParamPatch) => string;
  onReveal: (tab: CohortTab) => void;
  className?: string;
}) {
  const staff = useStaffRoutes();
  const scope = cohort.scope;
  const points =
    scope && scope.batch_id !== null
      ? (cohort.sittings ?? [])
          .filter((s) => s.batch_id === scope.batch_id && s.is_class && s.average_pct !== null)
          .sort((a, b) => (a.date < b.date ? -1 : 1))
      : [];
  const comparableTrend = points.length >= 2 && points.slice(1).every((s) => s.comparable_previous !== false);
  const paired = cohort.paired_change ?? null;
  const rows = (paired?.rows ?? []).filter((r) => r.comparable !== false && r.change !== null);
  const biggest = [...rows].sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0)).slice(0, 5);

  let body: ReactNode;
  let description: ReactNode;
  if (comparableTrend) {
    description = `Class average on each class test of ${scope?.batch_name ?? "this batch"}.`;
    body = (
      <LineChart
        unit="%"
        yDomain={[0, 100]}
        series={[
          {
            name: "Class average",
            series: 1,
            points: points.map((s) => ({
              x: dayMonth(s.date),
              y: s.average_pct ?? 0,
            })),
          },
        ]}
      />
    );
  } else if (biggest.length) {
    description =
      paired && paired.paired > 1
        ? `${plural(paired.paired, "student")} against their last comparable test: ${paired.improved} up 5 or more, ${paired.declined} down 5 or more, ${paired.steady} steady.`
        : "Against the student's last comparable test.";
    body = (
      <div className="min-w-0 max-w-full overflow-x-auto">
        <table className="w-full border-collapse">
          <caption className="sr-only">Change since each student&apos;s last test</caption>
          <thead>
            <tr>
              <th scope="col" className={th}>
                Student
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Last
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Now
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Change
              </th>
            </tr>
          </thead>
          <tbody>
            {biggest.map((r) => (
              <tr key={r.submission_id} className={tr}>
                <th scope="row" className={cn(td, "max-w-32 truncate text-left font-normal")}>
                  <Link href={reportHref(staff, r.submission_id)} className={nameLink}>
                    {r.name}
                  </Link>
                </th>
                <td className={cn(td, "text-right")}>{pct1(r.prev)}</td>
                <td className={cn(td, "text-right")}>{pct1(r.now)}</td>
                <td className={cn(td, "text-right font-medium", changeText(r.change))}>{signed1(r.change)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  } else {
    body = (
      <EmptyState
        title="Nothing to compare with yet."
        body={
          points.length === 1
            ? `${scope?.batch_name ?? "This batch"} has one class test so far; the trend appears after the second.`
            : "No student in this view has sat an earlier, comparable test."
        }
      />
    );
  }

  return (
    <Panel icon={TrendingUp}
      id="since-last"
      className={cn("scroll-mt-4", className)}
      title="Class Progress"
      description={description}
      action={
        <RevealLink href={href({ tab: "progress" })} tab="progress" onReveal={onReveal}>
          Progress
        </RevealLink>
      }
    >
      {body}
    </Panel>
  );
}
