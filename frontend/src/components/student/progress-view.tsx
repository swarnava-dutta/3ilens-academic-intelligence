"use client";

import Link from "next/link";
import { useState } from "react";
import { ChartColumn, ClipboardCheck, Crosshair, FileText, ShieldCheck, TrendingUp, TriangleAlert, Trophy } from "lucide-react";
import { DataTable as ChartTable, LineChart } from "@/components/charts";
import { SubjectDot } from "@/components/plan/plan-parts";
import { usePlanActions } from "@/components/report/pending-actions";
import {
  DataTable,
  Button,
  EmptyState,
  ErrorState,
  KpiBand,
  LinkButton,
  Notice,
  PageHeader,
  Panel,
  PanelSkeleton,
  Skeleton,
  Tag,
  link,
  tapTarget,
  type DataTableColumn,
  type KpiItem,
} from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { incompleteText, isPartialCounts } from "@/lib/attempt-scope";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { HistoryEntry, Result, TopicMastery } from "@/lib/types";
import { cn } from "@/lib/utils";
import { assessConfidence, RECENT_DAYS } from "./confidence";
import { CONFIDENCE_TONE, ConfidencePanel } from "./confidence-panel";
import { comparable, daysBetween, fmtDate, isFullPaper, istDay, marks, papersOnly, pct, signedMarks, testName, todayIst } from "./format";
import { trendWords } from "./home-panels";
import { useLatestReport, useMe, useReport } from "./use-student";

/** Skeleton lines inside a panel that is already drawn. */
function Loading({ label }: { label: string }) {
  return (
    <div aria-busy="true" className="space-y-2">
      <span role="status" className="sr-only">
        {label}
      </span>
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-2/3" />
    </div>
  );
}

/** A chapter must have this many questions in both tests before its change is shown. */
const MIN_QUESTIONS = 2;
/** Smaller changes than this (mastery points) are left out as noise. */
const MOVED_PTS = 10;

const NEET_SUBJECTS = ["Physics", "Chemistry", "Biology"] as const;

/** "Biology" covers Botany and Zoology papers too. */
function coversSubject(entry: HistoryEntry, subject: (typeof NEET_SUBJECTS)[number]): boolean {
  const s = entry.subjects.map((x) => x.toLowerCase());
  return subject === "Biology" ? s.some((x) => /bio|bot|zoo/.test(x)) : s.some((x) => x.startsWith(subject.slice(0, 4).toLowerCase()));
}

/** Chapters in both reports (enough questions each) whose result moved by MOVED_PTS or more. */
function movedChapters(latest: Result, previous: Result): { topic: string; subject: string; from: number; to: number }[] {
  const key = (t: TopicMastery) => `${t.subject.toLowerCase()}|${t.topic.toLowerCase()}`;
  const before = new Map(previous.topic_mastery.filter((t) => t.n >= MIN_QUESTIONS).map((t) => [key(t), t]));
  const out: { topic: string; subject: string; from: number; to: number }[] = [];
  for (const now of latest.topic_mastery) {
    const then = before.get(key(now));
    if (!then || now.n < MIN_QUESTIONS || Math.abs(now.mastery - then.mastery) < MOVED_PTS) continue;
    out.push({ topic: now.topic, subject: now.subject, from: then.mastery, to: now.mastery });
  }
  return out.sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from));
}

function MovedChapterRow({ chapter: m }: { chapter: ReturnType<typeof movedChapters>[number] }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
      <span className="inline-flex min-w-0 flex-wrap items-center gap-2 text-dense text-fg">
        <SubjectDot subject={m.subject} />
        <span className="font-semibold text-heading">{m.topic}</span>
        <span className="text-xs text-fg-muted">{m.subject}</span>
      </span>
      <span className="flex flex-wrap items-center gap-2 text-dense tabular-nums text-fg">
        <span className="whitespace-nowrap">{pct(m.from)} → {pct(m.to)}</span>
        <Tag tone={m.to > m.from ? "ok" : "warn"}>{signedMarks(Math.round(m.to - m.from))} pts</Tag>
      </span>
    </li>
  );
}

/** Chapters of one report by result band: assessed chapters only; the rest are not assessed. */
function chapterBands(result: Result) {
  const rows = result.topic_mastery.filter((t) => t.n > 0);
  return {
    assessed: rows.length,
    secure: rows.filter((t) => t.mastery >= 70).length,
    middle: rows.filter((t) => t.mastery >= 40 && t.mastery < 70).length,
    weak: rows.filter((t) => t.mastery < 40).length,
    thin: rows.filter((t) => t.n < 3).length,
  };
}

/** Score labels on the x axis ("3 Dec"), numbered when two tests share a day. */
function dayLabels(series: HistoryEntry[]): string[] {
  return series.map((p, i) => {
    const day = fmtDate(p.date).replace(/\s\d{4}$/, "");
    return series.findIndex((q, j) => j < i && fmtDate(q.date) === fmtDate(p.date)) >= 0 ? `${day} (${i + 1})` : day;
  });
}

/**
 * /student/progress (journeys S47-S50): the score over tests of the same length and subjects, the
 * chapters that moved between the last two of them, when each subject was last assessed, the chapters
 * the latest test covered (assessed is not the same as weak), and every graded test.
 */
export function StudentProgressView() {
  const me = useMe();
  const [today] = useState(todayIst);
  const [showAllTests, setShowAllTests] = useState(false);
  const { history, latest, previous, report, basis } = useLatestReport(me);
  const before = useReport(previous?.submission_id ?? null);
  const actions = usePlanActions(me.studentKey ?? "", true);
  const pendingActions = me.studentKey ? (
    <div className="mt-3 border-t border-line-soft pt-3">
      {actions.data ? (
        <p className="flex flex-wrap items-center gap-2 text-dense text-fg-muted">
          <span className="whitespace-nowrap tabular-nums">{plural(actions.data.pending.length, "pending action")}</span>
          <span aria-hidden>·</span>
          <Link href={`${routes.student.plan}#pending-actions`} className={cn(link, tapTarget, "whitespace-nowrap")}>Open Study Plan</Link>
        </p>
      ) : actions.loading ? (
        <p role="status" className="text-dense text-fg-muted">Loading your planned actions…</p>
      ) : (
        <ErrorState what="Could not load your planned actions." onRetry={() => void actions.reload()} retrying={actions.loading} detail={errorMessage(actions.error)} />
      )}
    </div>
  ) : null;

  const header = (
    <PageHeader title="Performance Trend" description="Your graded tests over time, what changed, and when each subject was last assessed." />
  );

  if (!history.data) {
    return (
      <div className="space-y-4">
        {header}
        {history.loading ? (
          <PanelSkeleton rows={5} label="Loading your progress" />
        ) : (
          <Panel icon={FileText} title="Your Tests">
            <ErrorState
              what="Could not load your graded tests."
              onRetry={() => void history.reload()}
              retrying={history.loading}
              detail={errorMessage(history.error)}
            />
          </Panel>
        )}
        {pendingActions}
      </div>
    );
  }

  const papers = papersOnly(history.data);
  if (!latest) {
    return (
      <div className="space-y-4">
        {header}
        <Panel icon={TrendingUp} title="Your Tests">
          <EmptyState
            title="No graded test yet."
            body="Progress starts with your first graded paper or online test. Nothing is estimated before then."
            action={
              <>
                <LinkButton href={routes.student.upload} variant="primary">
                  Upload a solved paper
                </LinkButton>
                <LinkButton href={routes.student.newTest}>Generate a test</LinkButton>
              </>
            }
          />
        </Panel>
        {pendingActions}
      </div>
    );
  }

  const series = papers.filter((p) => comparable(p, latest));
  const others = papers.length - series.length;
  const result = report.data ?? null;
  const confidence = assessConfidence(history.data, basis, today);
  const shape = `${plural(latest.outcome_counts?.total_questions ?? 0, "question")}, ${marks(latest.total_marks)} marks`;
  const labels = dayLabels(series);
  const bands = result ? chapterBands(result) : null;
  const best = series.reduce<HistoryEntry | null>((top, p) => (!top || p.pct > top.pct ? p : top), null);
  const change = previous ? latest.score - previous.score : null;

  const items: KpiItem[] = [
    {
      label: "Latest Score",
      value: marks(latest.score),
      unit: `/${marks(latest.total_marks)}`,
      caption: <>{pct(latest.pct)} · <span className="whitespace-nowrap">{fmtDate(latest.date)}</span></>,
      icon: Crosshair,
    },
    change !== null && previous
      ? {
          label: "Change",
          value: signedMarks(change),
          unit: Math.abs(change) === 1 ? "mark" : "marks",
          caption: <>since <span className="whitespace-nowrap">{fmtDate(previous.date)}</span></>,
          captionTone: change > 0 ? "ok" : change < 0 ? "warn" : "neutral",
          icon: TrendingUp,
        }
      : { label: "Change", value: "—", caption: "No comparable earlier test", icon: TrendingUp },
    series.length >= 2 && best
      ? {
          label: "Best Score",
          value: String(Math.round(best.pct)),
          unit: "%",
          caption: <>Best of {series.length} comparable · <span className="whitespace-nowrap">{fmtDate(best.date)}</span></>,
          icon: Trophy,
        }
      : { label: "Best Score", value: "—", caption: "Needs 2 comparable tests", icon: Trophy },
    {
      label: "Graded Tests",
      value: String(papers.length),
      caption: `${series.length} like your latest`,
      icon: ClipboardCheck,
    },
    {
      label: "Chapters Below 40%",
      value: bands ? String(bands.weak) : "—",
      caption: bands ? `of ${plural(bands.assessed, "chapter")} assessed` : "From your latest report",
      captionTone: bands && bands.weak ? "bad" : "neutral",
      icon: TriangleAlert,
    },
    confidence
      ? {
          label: "Confidence in Assessment",
          value: <Tag tone={CONFIDENCE_TONE[confidence.level]}>{confidence.level}</Tag>,
          caption: "Evidence behind your results",
          captionTone: CONFIDENCE_TONE[confidence.level] === "ok" ? "ok" : CONFIDENCE_TONE[confidence.level] === "warn" ? "warn" : "neutral",
          icon: ShieldCheck,
        }
      : { label: "Confidence in Assessment", value: "—", caption: "Checking the evidence", icon: ShieldCheck },
  ];

  const scorePanel = (
    <Panel
      id="score"
      icon={TrendingUp}
      title="Score Over Time"
      description={<><span className="whitespace-nowrap tabular-nums">{shape}</span> · {latest.subjects.join(", ")} · Comparable tests only</>}
    >
      {series.length >= 2 && previous ? (
        <>
          <LineChart
            series={[{ name: "Score", series: 1, points: series.map((p, i) => ({ x: labels[i], y: Math.round(p.pct) })) }]}
            yDomain={[0, 100]}
            unit="%"
            insight={
              <>
                <strong className="mb-1 flex flex-wrap items-center gap-2">
                  <TrendingUp aria-hidden className="size-3.5" strokeWidth={2} />
                  Trend Insight
                </strong>
                {trendWords(latest.pct - previous.pct)} since <span className="whitespace-nowrap">{fmtDate(previous.date)}</span>: {marks(previous.score)} then, {marks(latest.score)} now. Different
                questions each time, so small changes can be noise.
              </>
            }
          />
          <ChartTable
            table={{
              columns: ["Test", "Date", "Score", "%"],
              rows: series.map((p) => [testName(p.rubric_name), fmtDate(p.date), `${marks(p.score)}/${marks(p.total_marks)}`, pct(p.pct)]),
            }}
          />
        </>
      ) : (
        <EmptyState
          title={`One graded test of this kind so far: ${marks(latest.score)}/${marks(latest.total_marks)} (${pct(latest.pct)}) on ${fmtDate(latest.date)}.`}
          body="Take another test of the same length, subjects and chapters to see whether your score moved."
          action={<LinkButton href={routes.student.newTest}>Generate a test</LinkButton>}
        />
      )}
      {others > 0 ? (
        <Notice tone="info" className="mt-3">
          {plural(others, "other test")} of a different length, subjects or chapters, or incomplete, {others === 1 ? "is" : "are"} listed below, not in this line.
        </Notice>
      ) : null}
      {pendingActions}
    </Panel>
  );

  // When each subject was last assessed, with a neutral note for older evidence.
  const subjects = NEET_SUBJECTS.map((subject) => {
    const covering = papers.filter((p) => coversSubject(p, subject));
    const last = covering.at(-1) ?? null;
    const age = last ? daysBetween(istDay(last.date), today) : null;
    const rollups = (result?.subject_rollup ?? []).filter((r) =>
      subject === "Biology" ? /^(bio|bot|zoo)/i.test(r.subject) : r.subject.toLowerCase().startsWith(subject.slice(0, 4).toLowerCase()),
    );
    const max = rollups.reduce((sum, r) => sum + r.max_marks, 0);
    const latestPct = coversSubject(latest, subject) && max > 0 ? (100 * rollups.reduce((sum, r) => sum + r.score, 0)) / max : null;
    return { subject, last, age, tests: covering.length, latestPct };
  });

  const moved = result && before.data ? movedChapters(result, before.data) : [];

  const allColumns: DataTableColumn<HistoryEntry>[] = [
    {
      key: "test",
      header: "Test",
      cell: (h) => (
        <>
          {testName(h.rubric_name)}
          {h.outcome_counts && isPartialCounts(h.outcome_counts) ? (
            <span className="block text-xs font-normal text-fg-muted">{incompleteText(h.outcome_counts)}. Not used for trends.</span>
          ) : null}
        </>
      ),
      sortValue: (h) => testName(h.rubric_name),
    },
    { key: "date", header: "Graded", cell: (h) => <span className="whitespace-nowrap">{fmtDate(h.date)}</span>, sortValue: (h) => h.date },
    {
      key: "score",
      header: "Score",
      align: "right",
      cell: (h) => (
        <span className="whitespace-nowrap tabular-nums">
          <span className="font-bold text-heading">{marks(h.score)}</span>
          <span className="text-fg-muted">/{marks(h.total_marks)}</span>
        </span>
      ),
      sortValue: (h) => h.pct,
    },
    { key: "pct", header: "%", align: "right", hideBelow: "sm", cell: (h) => <span className="whitespace-nowrap tabular-nums">{pct(h.pct)}</span>, sortValue: (h) => h.pct },
    { key: "subjects", header: "Subjects", hideBelow: "md", cell: (h) => h.subjects.join(", ") },
  ];

  const chaptersPanel = (
    <Panel
      icon={ChartColumn}
      title="Chapter Coverage"
      description={`${testName(latest.rubric_name)} · ${isFullPaper(latest) ? "Full test" : "Latest test"}`}
    >
      <Notice tone="info" className="mb-3">Only assessed chapters have a result. Not assessed is not the same as weak.</Notice>
      {bands ? (
        <dl className="grid grid-cols-3 gap-2">
          {[
            { label: "70% or more", value: bands.secure, tone: "ok" as const },
            { label: "40 to 69%", value: bands.middle, tone: "warn" as const },
            { label: "Below 40%", value: bands.weak, tone: "bad" as const },
          ].map((b) => (
            <div key={b.label} className="flex min-w-0 flex-col-reverse items-center rounded-control border border-line-soft bg-surface p-2.5 text-center">
              <dt className="mt-1"><Tag tone={b.tone}>{b.label}</Tag></dt>
              <dd className="text-figure font-extrabold tabular-nums text-heading">{b.value}</dd>
            </div>
          ))}
        </dl>
      ) : report.loading ? (
        <Loading label="Loading your latest report" />
      ) : (
        <ErrorState what="Could not load your latest report." onRetry={() => void report.reload()} retrying={report.loading} detail={errorMessage(report.error)} />
      )}
      {bands ? (
        <div className="mt-3 space-y-1 text-dense text-fg-muted">
          <p>
            {plural(bands.assessed, "chapter")} assessed in {testName(latest.rubric_name)}
            {bands.thin ? `; ${bands.thin} of them from fewer than 3 questions` : ""}.
          </p>
          <Link href={routes.student.report(latest.submission_id)} className={cn(link, tapTarget)}>
            See each chapter in the report
          </Link>
        </div>
      ) : null}
    </Panel>
  );

  return (
    <div className="space-y-4">
      {header}
      <KpiBand
        label="Performance summary"
        intro={{ title: "Your Trend", description: "Score over comparable tests and what moved", note: <>{testName(latest.rubric_name)} · <span className="whitespace-nowrap">{fmtDate(latest.date)}</span></> }}
        items={items}
      />

      {scorePanel}
      <div className="grid items-start gap-3 md:grid-cols-2">
        {confidence ? (
          <ConfidencePanel confidence={confidence} />
        ) : confidence === undefined ? (
          <PanelSkeleton rows={3} label="Loading confidence in assessment" />
        ) : null}
        {chaptersPanel}
      </div>

      <Panel icon={ChartColumn} title="By Subject">
        <ul className="divide-y divide-line-soft">
          {subjects.map((s) => (
            <li key={s.subject} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h4 className="inline-flex items-center gap-1.5 whitespace-nowrap text-dense font-semibold text-heading">
                  <SubjectDot subject={s.subject} />{s.subject}
                </h4>
                {s.latestPct !== null ? (
                  <p className="text-dense text-fg-muted"><span className="whitespace-nowrap font-bold tabular-nums text-heading">{pct(s.latestPct)}</span> in latest test</p>
                ) : <Tag>Not in latest test</Tag>}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                {s.last ? <span>Last assessed <span className="whitespace-nowrap">{fmtDate(s.last.date)}</span></span> : <span>Not assessed yet</span>}
                {s.age !== null && s.age > RECENT_DAYS ? <Tag tone="info">Over {RECENT_DAYS} days ago</Tag> : null}
                <span className="whitespace-nowrap">{plural(s.tests, "graded test")}</span>
                <Link href={routes.student.newTest} aria-label={`Take a short ${s.subject} retest`} className={cn(link, tapTarget, "whitespace-nowrap text-xs")}>
                  Take a short retest
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      {previous ? (
          <Panel
            icon={ChartColumn}
            title="Chapters That Moved"
            description={<><span className="whitespace-nowrap">{fmtDate(previous.date)}</span> to <span className="whitespace-nowrap">{fmtDate(latest.date)}</span> · <span className="whitespace-nowrap tabular-nums">{MIN_QUESTIONS}+ questions</span> in both · <span className="whitespace-nowrap tabular-nums">{MOVED_PTS}+ points</span></>}
          >
            {!report.data && report.loading ? (
              <Loading label="Loading the latest report" />
            ) : !report.data ? (
              <ErrorState what="Could not load the latest report." onRetry={() => void report.reload()} retrying={report.loading} detail={errorMessage(report.error)} />
            ) : !before.data && before.loading ? (
              <Loading label="Loading the earlier report" />
            ) : !before.data ? (
              <ErrorState
                what="Could not load the earlier report."
                onRetry={() => void before.reload()}
                retrying={before.loading}
                detail={errorMessage(before.error)}
              />
            ) : moved.length ? (
              <>
                <ul className="divide-y divide-line-soft">
                  {moved.slice(0, 5).map((m) => <MovedChapterRow key={`${m.subject}-${m.topic}`} chapter={m} />)}
                </ul>
                {moved.length > 5 ? (
                  <details className="group mt-2">
                    <summary className={cn(link, tapTarget, "cursor-pointer list-none whitespace-nowrap text-xs [&::-webkit-details-marker]:hidden")}>
                      <span className="group-open:hidden">View all {moved.length} chapters</span>
                      <span className="hidden group-open:inline">Show fewer</span>
                    </summary>
                    <ul className="mt-2 divide-y divide-line-soft">
                      {moved.slice(5).map((m) => <MovedChapterRow key={`${m.subject}-${m.topic}`} chapter={m} />)}
                    </ul>
                  </details>
                ) : null}
              </>
            ) : (
              <p className="text-dense text-fg-muted">No chapter moved by {MOVED_PTS} points or more.</p>
            )}
          </Panel>
      ) : null}

      <Panel
        icon={FileText}
        title="Every Graded Test"
        description="Newest first · Open a test for its full report"
        action={papers.length > 5 ? <Button size="sm" onClick={() => setShowAllTests((shown) => !shown)} aria-expanded={showAllTests}>{showAllTests ? "Show fewer" : `View all ${papers.length}`}</Button> : undefined}
        flush
      >
        <DataTable
          columns={allColumns}
          rows={showAllTests ? [...papers].reverse() : [...papers].reverse().slice(0, 5)}
          onSortChange={() => setShowAllTests(true)}
          rowKey={(h) => h.submission_id}
          rowHref={(h) => routes.student.report(h.submission_id)}
          caption="Every graded test"
        />
      </Panel>
    </div>
  );
}
