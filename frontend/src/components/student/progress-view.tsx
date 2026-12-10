"use client";

import Link from "next/link";
import { useState } from "react";
import { ChartColumn, ClipboardCheck, FileText, TrendingUp, Trophy } from "lucide-react";
import { DataTable as ChartTable, LineChart } from "@/components/charts";
import { SubjectDot, subjectSlot } from "@/components/plan/plan-parts";
import {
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
  type KpiItem,
} from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { isPartialCounts } from "@/lib/attempt-scope";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { HistoryEntry, Result, TopicMastery } from "@/lib/types";
import { cn } from "@/lib/utils";
import { assessConfidence, RECENT_DAYS } from "./confidence";
import { ConfidencePanel } from "./confidence-panel";
import { LABELS, comparable, daysBetween, fmtDate, isFullPaper, istDay, marks, papersOnly, pct, signedMarks, testName, todayIst } from "./format";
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
    secure: rows.filter((t) => t.mastery >= 70).length,
    middle: rows.filter((t) => t.mastery >= 40 && t.mastery < 70).length,
    weak: rows.filter((t) => t.mastery < 40).length,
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
 * /student/progress (journeys S47-S50): the score over tests of the same length and subjects (until
 * there are two, each subject's score across every complete graded test), the chapters that moved
 * between the last two of them, when each subject was last assessed, and the chapters the latest test
 * covered (assessed is not the same as weak). The paper is named once, in the band.
 */
export function StudentProgressView() {
  const me = useMe();
  const [today] = useState(todayIst);
  const { history, latest, previous, report, basis } = useLatestReport(me);
  const before = useReport(previous?.submission_id ?? null);
  const retryAll = () => { void history.reload(); void report.reload(); void before.reload(); };

  const header = (
    <PageHeader title={LABELS.trend} description="Your graded tests over time, what changed, and when each subject was last assessed." />
  );

  const failure = (!history.data && history.error) || (latest && !report.data && report.error) || (previous && !before.data && before.error);
  if (failure) return <div className="space-y-4">{header}<ErrorState what="Could not load your performance trend." onRetry={retryAll} retrying={history.loading || report.loading || before.loading} detail={errorMessage(failure)} /></div>;
  if (!history.data) {
    return (
      <div className="space-y-4">
        {header}
        {history.loading ? (
          <PanelSkeleton rows={5} label="Loading your progress" />
        ) : (
          <Panel icon={FileText} title={LABELS.results}>
            <ErrorState
              what="Could not load your graded tests."
              onRetry={retryAll}
              retrying={history.loading}
              detail={errorMessage(history.error)}
            />
          </Panel>
        )}
      </div>
    );
  }

  const papers = papersOnly(history.data);
  if (!latest) {
    return (
      <div className="space-y-4">
        {header}
        <Panel icon={TrendingUp} title={LABELS.trend}>
          <EmptyState
            title="No graded test yet."
            body="Progress starts with your first graded paper or online test. Nothing is estimated before then."
            action={
              <>
                <LinkButton href={`${routes.student.upload}#upload`} variant="primary">
                  {LABELS.upload}
                </LinkButton>
                <LinkButton href={routes.student.newTest}>{LABELS.newTest}</LinkButton>
              </>
            }
          />
        </Panel>
      </div>
    );
  }

  const series = papers.filter((p) => comparable(p, latest));
  if (!report.data && !report.loading) return (
    <div className="space-y-4">
      {header}
      <Notice tone="info" action={<LinkButton href={routes.student.report(latest.submission_id)}>Open report</LinkButton>}>Your latest report is being prepared. Its analysis appears when it is ready.</Notice>
    </div>
  );
  const others = papers.length - series.length;
  const result = report.data ?? null;
  const confidence = assessConfidence(history.data, basis, today);
  const shape = `${plural(latest.outcome_counts?.total_questions ?? 0, "question")}, ${marks(latest.total_marks)} marks`;
  const labels = dayLabels(series);
  const bands = result ? chapterBands(result) : null;
  const best = series.reduce<HistoryEntry | null>((top, p) => (!top || p.pct > top.pct ? p : top), null);
  const change = previous ? latest.score - previous.score : null;

  // Change and Best score only once there are two comparable tests; the score itself is on the dashboard.
  const items: KpiItem[] = [
    ...(change !== null && previous && series.length >= 2 && best
      ? [
          {
            label: "Change",
            value: signedMarks(change),
            unit: Math.abs(change) === 1 ? "mark" : "marks",
            caption: <>since <span className="whitespace-nowrap">{fmtDate(previous.date)}</span></>,
            captionTone: change > 0 ? "ok" : change < 0 ? "warn" : "neutral",
            icon: TrendingUp,
          } satisfies KpiItem,
          {
            label: "Best score",
            value: String(Math.round(best.pct)),
            unit: "%",
            caption: <>Best of {series.length} comparable · <span className="whitespace-nowrap">{fmtDate(best.date)}</span></>,
            icon: Trophy,
          } satisfies KpiItem,
        ]
      : []),
    {
      label: "Graded tests",
      value: String(papers.length),
      caption: `${series.length} like your latest`,
      icon: ClipboardCheck,
    },
  ];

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

  // Until there are two comparable tests: each subject's score across the complete graded tests,
  // practice included (a one-subject test's own score, the latest test's subject marks).
  const complete = papers.filter((p) => !p.outcome_counts || !isPartialCounts(p.outcome_counts));
  const bySubject = subjects
    .map((s) => ({
      subject: s.subject,
      points: complete.flatMap((p) => {
        if (p.submission_id === latest.submission_id) return s.latestPct !== null ? [{ p, y: s.latestPct }] : [];
        const covered = NEET_SUBJECTS.filter((x) => coversSubject(p, x));
        return covered.length === 1 && covered[0] === s.subject ? [{ p, y: p.pct }] : [];
      }),
    }))
    .filter((s) => s.points.length);
  // The chart orders its x axis (Test 1, Test 2, ...) by first appearance: the longest series goes first.
  const most = Math.max(0, ...bySubject.map((s) => s.points.length));
  bySubject.sort((a, b) => Number(b.points.length === most) - Number(a.points.length === most));

  const scorePanel = series.length >= 2 && previous ? (
    <Panel
      id="score"
      icon={TrendingUp}
      title="Score over time"
      description={<><span className="whitespace-nowrap tabular-nums">{shape}</span> · {latest.subjects.join(", ")} · Comparable tests only</>}
    >
      <LineChart
        series={[{ name: "Score", series: 1, points: series.map((p, i) => ({ x: labels[i], y: Math.round(p.pct) })) }]}
        yDomain={[0, 100]}
        unit="%"
        insight={
          <>
            <strong className="mb-1 flex flex-wrap items-center gap-2">
              <TrendingUp aria-hidden className="size-3.5" strokeWidth={2} />
              Trend insight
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
      {others > 0 ? (
        <Notice tone="info" className="mt-3">
          {plural(others, "other test")} of a different length, subjects or chapters, or incomplete, {others === 1 ? "is" : "are"} available in My Results.
        </Notice>
      ) : null}
    </Panel>
  ) : (
    <Panel id="score" icon={TrendingUp} title="Score over time" description="Each subject across your complete graded tests, practice included">
      {most >= 2 ? (
        <>
          <LineChart
            series={bySubject.map((s) => ({
              name: s.subject,
              series: subjectSlot(s.subject) ?? "context",
              points: s.points.map((pt, i) => ({ x: `Test ${i + 1}`, y: Math.round(pt.y) })),
            }))}
            yDomain={[0, 100]}
            unit="%"
            insight={<>Each line is one subject on its own tests, oldest first. A score trend starts with a second test like your latest. Tests differ in length, so small changes can be noise.</>}
          />
          <ChartTable
            table={{
              columns: ["Subject", "Test", "Date", "%"],
              rows: bySubject.flatMap((s) => s.points.map((pt) => [s.subject, testName(pt.p.rubric_name), fmtDate(pt.p.date), pct(pt.y)])),
            }}
          />
        </>
      ) : (
        <p className="text-dense text-fg-muted">A score trend starts with a second test like your latest.</p>
      )}
      <LinkButton href={routes.student.newTest} className="mt-3">{LABELS.newTest}</LinkButton>
    </Panel>
  );

  const moved = result && before.data ? movedChapters(result, before.data) : [];

  const chaptersPanel = (
    <Panel
      icon={ChartColumn}
      title="Chapter coverage"
      description={isFullPaper(latest) ? "Your latest full test" : "Your latest test"}
    >
      <Notice tone="info" className="mb-3">Only assessed chapters have a result. Not assessed is not the same as weak.</Notice>
      {bands ? (
        <dl className="grid grid-cols-3 gap-2">
          {[
            { label: "70% or more", value: bands.secure, tone: "ok" as const },
            { label: "40 to 69%", value: bands.middle, tone: "warn" as const },
            { label: "Chapters below 40%", value: bands.weak, tone: "bad" as const },
          ].map((b) => (
            <div key={b.label} className="flex min-w-0 flex-col-reverse items-center justify-end rounded-control border border-line-soft bg-surface p-2.5 text-center">
              <dt className="mt-1"><Tag tone={b.tone} className="whitespace-normal">{b.label}</Tag></dt>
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
        <Link href={routes.student.report(latest.submission_id)} className={cn(link, tapTarget, "mt-3 text-dense")}>
          See each chapter in the report
        </Link>
      ) : null}
    </Panel>
  );

  return (
    <div className="space-y-4">
      {header}
      <KpiBand
        label="Performance summary"
        intro={{ title: "Your trend", description: "Score over comparable tests and what moved", note: <>{testName(latest.rubric_name)} · <span className="whitespace-nowrap">{fmtDate(latest.date)}</span></> }}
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

      <Panel icon={ChartColumn} title="By subject" description="Choose a subject for a new practice test on it.">
        <ul className="divide-y divide-line-soft">
          {subjects.map((s) => (
            <li key={s.subject} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h4 className="inline-flex items-center gap-1.5 whitespace-nowrap text-dense font-semibold text-heading">
                  <SubjectDot subject={s.subject} />
                  <Link href={`${routes.student.newTest}?${new URLSearchParams({ kind: "practice", subject: s.subject })}`} className={cn(link, tapTarget)}>
                    {s.subject}<span className="sr-only">: {LABELS.newTest}</span>
                  </Link>
                </h4>
                {s.latestPct !== null ? (
                  <p className="text-dense text-fg-muted"><span className="whitespace-nowrap font-bold tabular-nums text-heading">{pct(s.latestPct)}</span> in latest test</p>
                ) : <Tag>Not in latest test</Tag>}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                {s.last ? <span>Last assessed <span className="whitespace-nowrap">{fmtDate(s.last.date)}</span></span> : <span>Not assessed yet</span>}
                {s.age !== null && s.age > RECENT_DAYS ? <Tag tone="info">Over {RECENT_DAYS} days ago</Tag> : null}
                <span className="whitespace-nowrap">{plural(s.tests, "graded test")}</span>
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      {previous ? (
          <Panel
            icon={ChartColumn}
            title="Chapters that moved"
            description={<><span className="whitespace-nowrap">{fmtDate(previous.date)}</span> to <span className="whitespace-nowrap">{fmtDate(latest.date)}</span> · <span className="whitespace-nowrap tabular-nums">{MIN_QUESTIONS}+ questions</span> in both · <span className="whitespace-nowrap tabular-nums">{MOVED_PTS}+ points</span></>}
          >
            {!report.data && report.loading ? (
              <Loading label="Loading the latest report" />
            ) : !report.data ? (
              <ErrorState what="Could not load the latest report." onRetry={() => void report.reload()} retrying={report.loading} detail={errorMessage(report.error)} />
            ) : !before.data && before.loading ? (
              <Loading label="Loading the earlier report" />
            ) : !before.data ? (
              <p className="text-dense text-fg-muted">The earlier report is not available yet.</p>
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


    </div>
  );
}
