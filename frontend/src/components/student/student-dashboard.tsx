"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Clock, Crosshair, Gauge, LayoutGrid, TriangleAlert, X } from "lucide-react";
import { fmt1 } from "@/components/plan/plan-parts";
import { useUnseenReports } from "@/components/shell/report-alerts";
import { useSession } from "@/components/shell/session-context";
import {
  BandSkeleton,
  Button,
  ErrorState,
  IconButton,
  KpiBand,
  LinkButton,
  Notice,
  PageHeader,
  PanelSkeleton,
  Tag,
  tab,
  tabList,
  TabLabel,
  type KpiItem,
} from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { routes } from "@/lib/routes";
import { markReportSeen, seenReports } from "@/lib/student-api";
import type { HistoryEntry, Result, Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { assessConfidence, type Confidence } from "./confidence";
import { DuePanel } from "./due-panel";
import { LABELS, awaitingRelease, fmtDate, isOpen, marks, papersOnly, pct, testName, todayIst } from "./format";
import { BAND_TONE, CRITICAL, VIEWS, bandOf, partOfDay, trendSeries, viewOf, type HomeView } from "./home-data";
import {
  ErrorsPanel,
  ExamPanel,
  RoiPanel,
  TakeawaysPanel,
  TopicsPanel,
  TrendPanel,
  viewHref,
  type Pending,
} from "./home-panels";
import { MilestonePanel, PlanPriorities } from "./home-side";
import { StartPanel } from "./start-panel";
import { useAssignments, useLatestReport, useMe, useSheets, useStudentActions, useStudentWeightage } from "./use-student";

function ReportNotices({ sheets, history, studentKey }: { sheets: Submission[]; history: HistoryEntry[]; studentKey: string | null }) {
  const [dismissed, setDismissed] = useState<Set<number>>(() => studentKey ? seenReports(studentKey) : new Set());
  // More than one new report: point to My Results (which tags them "New") instead of naming the newest.
  const unseen = useUnseenReports();
  const ready = sheets
    .filter((sheet) => sheet.status === "COMPLETED" && !awaitingRelease(sheet) && !dismissed.has(sheet.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const waiting = sheets.filter(awaitingRelease).length;
  // Only the newest is named, so opening or dismissing it clears the older unseen ones too.
  function dismissAll() {
    if (studentKey) ready.forEach((sheet) => markReportSeen(studentKey, sheet.id));
    setDismissed((previous) => new Set([...previous, ...ready.map((sheet) => sheet.id)]));
  }
  const waitingText = waiting
    ? `${waiting} ${waiting === 1 ? "result is" : "results are"} waiting for your teacher to release ${waiting === 1 ? "it" : "them"}.`
    : null;
  const latest = ready[0];
  if (!latest) return waitingText ? <Notice tone="info">{waitingText}</Notice> : null;
  const name = testName(history.find((entry) => entry.submission_id === latest.id)?.rubric_name ??
    latest.original_filename.replace(/^Online test \d+ - /, "").replace(/\.[^.]+$/, "")) || "Your test";
  return (
    <Notice
      tone="ok"
      className="max-sm:[&>div:last-child]:basis-full"
      action={
        <span className="flex max-w-full flex-wrap items-center gap-2">
          {unseen > 1 ? (
            <LinkButton href={routes.student.reports} size="sm" variant="secondary">
              Open {LABELS.results}
            </LinkButton>
          ) : (
            <LinkButton href={routes.student.report(latest.id)} size="sm" variant="secondary" onClick={dismissAll}>
              Open report
            </LinkButton>
          )}
          <IconButton icon={X} label="Dismiss report notice" onClick={dismissAll} />
        </span>
      }
    >
      {unseen > 1 ? (
        <p className="line-clamp-1 font-semibold text-heading">{unseen} new reports ready</p>
      ) : (
        <p className="line-clamp-1" title={`New report ready: ${name}`}>
          New report ready: <span className="font-semibold text-heading">{name}</span>
        </p>
      )}
      {waitingText ? <p className="mt-0.5 text-xs text-fg-muted">{waitingText}</p> : null}
    </Notice>
  );
}

const noSubscribe = () => () => {};

/** "Good afternoon, Aarav" on the viewer's clock; "Hello, Aarav" in the server render. */
function useGreeting(name: string): string {
  const part = useSyncExternalStore<string | null>(noSubscribe, () => partOfDay(new Date().getHours()), () => null);
  const first = name.trim().split(/\s+/)[0] || name;
  return `${part ?? "Hello"}, ${first}`;
}

function ViewTabs({ view }: { view: HomeView | null }) {
  const tabs = [
    { key: "overview", label: "Overview", Icon: LayoutGrid, href: viewHref(null), current: view === null },
    ...VIEWS.map(({ key, label, Icon }) => ({ key, label, Icon, href: viewHref(key), current: view === key })),
  ];
  const list = useRef<HTMLUListElement>(null);
  // On phones the row scrolls sideways: centre the open view's tab without scrolling the page.
  useEffect(() => {
    const row = list.current;
    const on = row?.querySelector('[aria-current="page"]');
    if (!row || !on) return;
    const a = on.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    row.scrollLeft += a.left - r.left - (r.width - a.width) / 2;
  }, [view]);
  return (
    <nav aria-label="Dashboard views">
      <ul ref={list} className={tabList}>
        {tabs.map(({ key, label, Icon, href, current }) => (
          <li key={key} className="min-w-0">
            <Link href={href} scroll={false} aria-current={current ? "page" : undefined} className={cn(tab, "h-full w-full")}>
              <Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.75} />
              <TabLabel>{label}</TabLabel>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function summaryItems(result: Result, confidence: Confidence | null | undefined): KpiItem[] {
  const plan = result.study_plan;
  const band = bandOf(result);
  const limited = confidence?.level === "Limited";
  const assessed = result.topic_mastery.filter((t) => t.n > 0);
  const critical = assessed.filter((t) => t.mastery < CRITICAL).length;
  // The ranked chapters are Up next's list (and the Study Plan's count), so no tile repeats them here.
  return [
    { label: LABELS.score, value: marks(result.submission.total_score), unit: <span className="inline-block align-middle text-xs leading-tight">/{marks(result.submission.total_marks)}<span className="block">· {pct(result.percentage)}</span></span>, caption: "Latest complete paper", icon: Crosshair, href: routes.student.report(result.submission.id) },
    { label: "Exam readiness", value: <Tag tone={limited ? "warn" : BAND_TONE[band.key]}>{limited ? "Limited evidence" : band.label}</Tag>, caption: confidence ? limited ? confidence.next : `${confidence.level} confidence · ${confidence.short}` : "Based on your assessed chapters", icon: Gauge, href: `${routes.student.progress}#confidence` },
    { label: `Chapters below ${CRITICAL}%`, value: critical, caption: `of ${assessed.length} assessed`, icon: TriangleAlert, href: viewHref("topics") },
    { label: LABELS.studyTime, value: fmt1(plan.study_hours), unit: "h", caption: "Priority-adjusted weekly plan", icon: Clock, href: routes.student.plan },
  ];
}

function SlowResults({ onRetry }: { onRetry?: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);
  return slow ? (
    <div className="flex flex-wrap items-center gap-2 text-dense text-fg-muted">
      <p role="status">Still loading your results…</p>
      {onRetry ? <Button size="sm" onClick={onRetry}>Retry</Button> : null}
    </div>
  ) : null;
}

function HomeSkeleton({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="space-y-4">
      <BandSkeleton label="Loading your dashboard" />
      <PanelSkeleton rows={4} label="Loading your dashboard" />
      <SlowResults onRetry={onRetry} />
    </div>
  );
}

export function StudentDashboard() {
  return (
    <Suspense fallback={<HomeSkeleton onRetry={() => window.location.reload()} />}>
      <Home />
    </Suspense>
  );
}

function Home() {
  const user = useSession();
  const me = useMe();
  const view = viewOf(useSearchParams().get("view"));
  const greeting = useGreeting(user.name);
  const [today] = useState(todayIst);
  const sheets = useSheets(me);
  const finished = sheets.data?.filter((s) => s.status === "COMPLETED").length;
  const { history, latest, previous, report, basis } = useLatestReport(me, finished);
  const assignments = useAssignments(me);
  const weightage = useStudentWeightage();
  const actions = useStudentActions(me);
  const header = <PageHeader title="Dashboard" greeting={greeting} description="Here's your exam readiness and personalised plan" />;
  const retryAll = () => {
    void history.reload();
    void report.reload();
    void sheets.reload();
    void assignments.reload();
    void weightage.reload();
    void actions.pending.reload();
    void actions.completed.reload();
  };
  const failure = (!history.data && history.error) || (latest && !report.data && report.error)
    || (!sheets.data && sheets.error) || (!assignments.data && assignments.error)
    || (!actions.pending.data && actions.pending.error) || (!actions.completed.data && actions.completed.error)
    || (latest && !weightage.data && weightage.error);
  if (failure) return (
    <div className="space-y-4">
      {header}
      <ErrorState what="Could not load your dashboard." onRetry={retryAll} retrying={history.loading || report.loading || sheets.loading || assignments.loading || actions.pending.loading || actions.completed.loading || weightage.loading} detail={errorMessage(failure)} />
    </div>
  );
  if (!history.data) return <div className="space-y-4">{header}<HomeSkeleton onRetry={retryAll} /></div>;
  const all = history.data;
  const result = basis ?? null;
  const confidence = assessConfidence(all, basis, today);
  const pending: Pending = { loading: Boolean(latest) && basis === undefined, blocked: !result, note: null, action: null };
  const matrix = weightage.data ?? null;
  const matrixPending = { loading: !matrix && weightage.loading, error: !matrix ? weightage.error : null, onRetry: retryAll };
  const milestone = [...(assignments.data ?? [])].filter(isOpen).sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"))[0];
  const upNext = (
    <MilestonePanel assignments={assignments.data} assignment={milestone ?? null} result={result} loading={!assignments.data && assignments.loading} onRetry={retryAll} pending={pending}>
      <DuePanel assignments={assignments} actions={actions.pending} skipId={milestone?.assignment_id} />
      <PlanPriorities result={result} pending={pending} completed={actions.completed} />
    </MilestonePanel>
  );
  const notices = <ReportNotices key={me.studentKey} sheets={sheets.data ?? []} history={all} studentKey={me.studentKey} />;
  if (!latest) return (
    <div className="space-y-4">
      {header}
      {notices}
      <div className="grid items-start gap-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(240px,30%)]">
        <StartPanel firstUse className="order-2 min-[1101px]:order-1" />
        <aside aria-label="Up next" className="order-1 min-w-0 min-[1101px]:order-2">{upNext}</aside>
      </div>
    </div>
  );
  const series = trendSeries(all, latest);
  return (
    // Below 1101 px the grid below dissolves (contents) so Up next can sit right under the header.
    <div className="flex flex-col gap-3.5">
      <div className="order-[-2] space-y-3.5">
        {header}
        {notices}
      </div>
      {result ? <KpiBand label={LABELS.readiness} intro={{ title: LABELS.readiness, description: "Your performance and preparation at a glance" }} items={summaryItems(result, confidence)} basis={<>Illustrative estimates · {testName(latest.rubric_name)}, graded {fmtDate(latest.date)}.</>} /> : pending.loading ? <BandSkeleton label="Loading your readiness" /> : <Notice tone="info" action={<Button size="sm" busy={report.loading} onClick={retryAll}>Try again</Button>}>Your latest report is not ready yet.</Notice>}
      {pending.loading ? <SlowResults onRetry={retryAll} /> : null}
      <ViewTabs view={view} />
      {view ? (
        <div className="space-y-3">
          {view === "exam" ? <ExamPanel result={result} matrix={matrix} matrixPending={matrixPending} history={all} pending={pending} /> : null}
          {view === "topics" ? <TopicsPanel result={result} matrix={matrix} matrixPending={matrixPending} history={all} pending={pending} full /> : null}
          {view === "roi" ? <RoiPanel result={result} pending={pending} /> : null}
          {view === "errors" ? <ErrorsPanel result={result} pending={pending} full /> : null}
        </div>
      ) : (
        <div className="grid items-start gap-3 max-[1100px]:contents min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(205px,20%)]">
          <aside aria-label="Up next" className="order-[-1] min-w-0 min-[1101px]:order-2">{upNext}</aside>
          <div className="grid min-w-0 items-start gap-3 min-[701px]:grid-cols-2 min-[1101px]:order-1">
            <TopicsPanel result={result} matrix={matrix} matrixPending={matrixPending} history={all} pending={pending} />
            <ErrorsPanel result={result} pending={pending} />
            <TakeawaysPanel result={result} pending={pending} />
            <TrendPanel series={series} latest={latest} previous={previous} graded={papersOnly(all).length} pending={pending} />
          </div>
        </div>
      )}
    </div>
  );
}
