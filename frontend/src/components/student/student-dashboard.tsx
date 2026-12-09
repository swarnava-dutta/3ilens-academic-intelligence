"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Ban, Clock, Crosshair, FileText, Gauge, Rocket, ShieldCheck, Target, TriangleAlert, X } from "lucide-react";
import { DeprioritiseList, StudyTimeTable, fmt1, subjectHours } from "@/components/plan/plan-parts";
import { useSession } from "@/components/shell/session-context";
import {
  BandSkeleton,
  Button,
  DataTable,
  ErrorState,
  IconButton,
  KpiBand,
  LinkButton,
  Notice,
  PageHeader,
  Panel,
  PanelSkeleton,
  Skeleton,
  Tag,
  link,
  tab,
  tabList,
  TabLabel,
  tapTarget,
  type DataTableColumn,
  type KpiItem,
} from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import { markReportSeen, seenReports } from "@/lib/student-api";
import type { HistoryEntry, Result, Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { assessConfidence, type Confidence } from "./confidence";
import { CONFIDENCE_TONE, ConfidencePanel } from "./confidence-panel";
import { DuePanel } from "./due-panel";
import { fmtDate, inFlight, isOpen, marks, papersOnly, pct, testName, todayIst } from "./format";
import { BAND_TONE, CRITICAL, VIEWS, bandOf, partOfDay, trendSeries, viewOf, type HomeView } from "./home-data";
import {
  DownloadPanel,
  ErrorsPanel,
  ExamPanel,
  RoiPanel,
  StrengthsPanel,
  StudyTimePanel,
  TakeawaysPanel,
  TopicsPanel,
  TrendPanel,
  viewHref,
  type Pending,
} from "./home-panels";
import { DeprioritisePanel, MilestonePanel, PersonalPlanPanel, type StudentActionState } from "./home-side";
import { StudentPlanChecklist } from "./home-plan";
import { allProvisional, sharedSheetContext, SheetsTable } from "./sheets-table";
import { StartPanel } from "./start-panel";
import { useAssignments, useLatestReport, useMe, useSheets, useStudentActions, useStudentWeightage } from "./use-student";

function ReportNotices({ sheets, history, studentKey }: { sheets: Submission[]; history: HistoryEntry[]; studentKey: string | null }) {
  const [dismissed, setDismissed] = useState<Set<number>>(() => studentKey ? seenReports(studentKey) : new Set());
  const ready = sheets
    .filter((sheet) => sheet.status === "COMPLETED" && !sheet.withheld && !dismissed.has(sheet.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  const waiting = sheets.filter((sheet) => sheet.withheld).length;
  function dismiss(id: number) {
    if (studentKey) markReportSeen(studentKey, id);
    setDismissed((previous) => new Set([...previous, id]));
  }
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
  const multiple = ready.length > 1;
  return (
    <Notice
      tone="ok"
      className="max-sm:[&>div:last-child]:basis-full"
      action={
        <span className="flex max-w-full flex-wrap items-center gap-2">
          <LinkButton href={routes.student.report(latest.id)} size="sm" variant="primary" onClick={() => dismiss(latest.id)}>
            {multiple ? "Open latest" : "Open report"}
          </LinkButton>
          {multiple ? <LinkButton href={routes.student.reports} size="sm" variant="link">See all</LinkButton> : null}
          <IconButton icon={X} label={multiple ? "Dismiss all" : "Dismiss report notice"} onClick={multiple ? dismissAll : () => dismiss(latest.id)} />
        </span>
      }
    >
      <p className="line-clamp-1" title={`${multiple ? `${ready.length} new reports ready · latest: ` : "New report ready: "}${name}`}>
        {multiple ? `${ready.length} new reports ready · latest: ` : "New report ready: "}
        <span className="font-semibold text-heading">{name}</span>
      </p>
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

/** The demo's tab grid: one link per view (aria-current on the open one). */
function ViewTabs({ view }: { view: HomeView | null }) {
  return (
    <nav aria-label="Dashboard views">
      <ul className={tabList}>
        {VIEWS.map(({ key, label, Icon }) => (
          <li key={key} className="min-w-0">
            <Link href={viewHref(key)} scroll={false} aria-current={view === key ? "page" : undefined} className={cn(tab, "h-full w-full")}>
              <Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.75} />
              <TabLabel>{label}</TabLabel>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The six Executive Summary cards. Before a report: dashes with what fills them. */
function summaryItems(result: Result | null, confidence: Confidence | null | undefined, waiting: string | null): KpiItem[] {
  const conf: KpiItem = confidence
    ? {
        label: "Confidence in Assessment",
        value: <Tag tone={CONFIDENCE_TONE[confidence.level]}>{confidence.level}</Tag>,
        caption: confidence.short,
        captionTone: CONFIDENCE_TONE[confidence.level] === "ok" ? "ok" : CONFIDENCE_TONE[confidence.level] === "warn" ? "warn" : "neutral",
        icon: ShieldCheck,
        href: `${viewHref(null)}#confidence`,
      }
    : { label: "Confidence in Assessment", value: "—", caption: confidence === null ? "No evidence yet" : "Checking the evidence", icon: ShieldCheck };
  if (!result) {
    const why = waiting ?? "After your first graded test";
    return [
      { label: "Observed Score", value: "—", caption: why, icon: Crosshair },
      { label: "Exam Readiness", value: "—", caption: confidence?.level === "Limited" ? "Limited scope, reassess" : "Illustrative indicator · not rank", icon: Gauge },
      { label: "Exam Preparation Priorities", value: "—", caption: "Gap, relevance, time & effort", icon: Rocket },
      { label: "Critical Risk Areas", value: "—", caption: `Mastery below ${CRITICAL}%`, icon: TriangleAlert },
      { label: "Study Allocation", value: "—", caption: "Weekly plan after a test", icon: Clock },
      conf,
    ];
  }
  const plan = result.study_plan;
  const band = bandOf(result);
  const critical = result.topic_mastery.filter((t) => t.n > 0 && t.mastery < CRITICAL).length;
  const focus = plan.focus;
  return [
    {
      label: "Observed Score",
      value: String(Math.round(plan.projected_score.current)),
      unit: "%",
      caption: `${marks(result.submission.total_score)} / ${marks(result.submission.total_marks)} marks`,
      icon: Crosshair,
      href: routes.student.report(result.submission.id),
    },
    {
      label: "Exam Readiness",
      value: confidence?.level === "Limited" ? "—" : <Tag tone={BAND_TONE[band.key]}>{band.label}</Tag>,
      caption: confidence?.level === "Limited" ? "Limited scope, reassess" : "Illustrative indicator · not rank",
      captionTone: confidence?.level === "Limited" ? "neutral" : BAND_TONE[band.key],
      icon: Gauge,
      href: routes.student.progress,
    },
    {
      label: "Exam Preparation Priorities",
      value: String(focus.length),
      unit: focus.length === 1 ? "topic" : "topics",
      caption: "Gap, relevance, time & effort",
      icon: Rocket,
      href: viewHref("roi"),
    },
    {
      label: "Critical Risk Areas",
      value: String(critical),
      unit: critical === 1 ? "topic" : "topics",
      caption: `Mastery below ${CRITICAL}%`,
      captionTone: critical ? "bad" : "ok",
      icon: TriangleAlert,
      href: viewHref("topics"),
    },
    {
      label: "Study Allocation",
      value: fmt1(plan.study_hours),
      unit: "hrs",
      caption: "Priority-adjusted weekly plan",
      captionTone: "ok",
      icon: Clock,
      href: viewHref("plan"),
    },
    conf,
  ];
}

/** The Study Plan view: the ranked checklist with its actions, weekly hours and what to drop. */
function PlanView({ result, pending, actions, completed }: { result: Result | null; pending: Pending; actions: StudentActionState; completed: StudentActionState }) {
  if (!result) {
    return (
      <Panel icon={Target} title="Personal preparation plan" tone="plan" description="Assessment practice or external review; no teaching content. Complete via submitted evidence or self-report.">
        {pending.loading ? <div aria-busy="true" className="space-y-2"><Skeleton className="h-6 w-full" /><Skeleton className="h-6 w-4/5" /><span role="status" className="sr-only">Loading your preparation plan</span></div> : (
          <>
            <p className="text-dense text-fg-muted">{pending.note ?? "Your plan is built from your first graded test."}</p>
            {pending.note ? null : <div className="mt-2.5">{pending.action}</div>}
          </>
        )}
      </Panel>
    );
  }
  const plan = result.study_plan;
  const { spare } = subjectHours(plan);
  return (
    <div className="grid items-start gap-3 min-[1101px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Panel
        icon={Target}
        title="Personal preparation plan"
        tone="plan"
        description="Assessment practice or external review; no teaching content. Complete via submitted evidence or self-report."
        action={
          <LinkButton href={routes.student.plan} size="sm">
            Full plan
          </LinkButton>
        }
      >
        <StudentPlanChecklist result={result} limit={5} pending={actions} completed={completed} />
      </Panel>
      <div className="grid gap-3">
        <Panel icon={Clock} title="Study Time Optimization" description={`${fmt1(plan.study_hours)} h a week${plan.strategy_title ? ` · ${plan.strategy_title}` : ""}`}>
          <StudyTimeTable plan={plan} />
          {spare >= 0.5 ? <p className="mt-2 text-xs text-fg-muted">{fmt1(spare)} h left free for revision.</p> : null}
        </Panel>
        <Panel icon={Ban} title="What to Deprioritize" tone="warn">
          <DeprioritiseList result={result} limit={5} />
        </Panel>
      </div>
    </div>
  );
}

/** The Mock Trend view's list of every graded paper. */
function AllTests({ papers }: { papers: HistoryEntry[] }) {
  const [showAll, setShowAll] = useState(false);
  const columns: DataTableColumn<HistoryEntry>[] = [
    { key: "test", header: "Test", cell: (h) => testName(h.rubric_name), sortValue: (h) => testName(h.rubric_name) },
    { key: "date", header: "Graded", cell: (h) => fmtDate(h.date), sortValue: (h) => h.date },
    {
      key: "score",
      header: "Score",
      align: "right",
      cell: (h) => (
        <span className="tabular-nums">
          <span className="font-bold text-heading">{marks(h.score)}</span>
          <span className="text-fg-muted">/{marks(h.total_marks)}</span>
        </span>
      ),
      sortValue: (h) => h.pct,
    },
    { key: "pct", header: "%", align: "right", hideBelow: "sm", cell: (h) => pct(h.pct), sortValue: (h) => h.pct },
    { key: "subjects", header: "Subjects", hideBelow: "md", cell: (h) => h.subjects.join(", ") },
  ];
  return (
    <Panel
      icon={FileText}
      title="Every Graded Test"
      description="Newest first · Open a test for its full report"
      action={papers.length > 5 ? <Button size="sm" onClick={() => setShowAll((shown) => !shown)} aria-expanded={showAll}>{showAll ? "Show fewer" : `View all ${papers.length}`}</Button> : undefined}
      flush
    >
      <DataTable
        columns={columns}
        rows={showAll ? [...papers].reverse() : [...papers].reverse().slice(0, 5)}
        onSortChange={() => setShowAll(true)}
        rowKey={(h) => h.submission_id}
        rowHref={(h) => routes.student.report(h.submission_id)}
        caption="Every graded test"
        empty={<p className="text-dense text-fg-muted">No graded test yet.</p>}
      />
    </Panel>
  );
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

/**
 * /student: the demo home. The Executive Summary band, the tab grid of views (?view=), then the
 * overview in three rows of panels with the plan, what to drop, the next milestone and what is due in
 * a side column. Before the first graded test it leads with the two ways to start and shows no score
 * or estimate. A view opens one panel full width with every row.
 */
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
  const notices = <ReportNotices key={me.studentKey} sheets={sheets.data ?? []} history={history.data ?? []} studentKey={me.studentKey} />;

  const all = history.data ?? [];
  const papers = papersOnly(all);
  const result = basis ?? null;
  const confidence = history.data ? assessConfidence(all, basis, today) : undefined;
  const matrix = weightage.data ?? null;
  const series = trendSeries(all, latest);
  const waiting = !history.data && history.error ? "Your results did not load."
    : latest && basis === null ? (report.error ? "Your latest report did not load." : "Your latest report is not ready yet.") : null;
  const pending: Pending = {
    loading: (!history.data && history.loading) || (Boolean(latest) && basis === undefined),
    note: waiting,
    action: latest || !history.data ? null : (
      <LinkButton href={routes.student.newTest} size="sm">
        Take a test
      </LinkButton>
    ),
  };
  const retryResults = () => {
    if (!history.data) void history.reload();
    else if (latest) void report.reload();
  };
  const matrixPending = {
    loading: !weightage.data && weightage.loading,
    error: !weightage.data ? weightage.error : null,
    onRetry: () => void weightage.reload(),
  };

  const latestSheet = sheets.data?.find((sheet) => sheet.id === latest?.submission_id);
  const origin = result?.submission.origin ?? latestSheet?.origin;
  const released = (result?.release?.status ?? latestSheet?.release_status) === "RELEASED";
  const basisStatus = latestSheet?.withheld
    ? "Provisional until your teacher releases it."
    : origin === "student"
      ? result ? "Your own practice, shown at once." : "Report being prepared. Your own practice is shown at once."
      : released
        ? "Released by your teacher."
        : result ? "Provisional report." : "Report being prepared.";
  const basisLine = latest
    ? <>{testName(latest.rubric_name)}, graded <span className="whitespace-nowrap">{fmtDate(latest.date)}</span>. {basisStatus}</>
    : "Nothing is estimated before your first graded test.";

  const band = pending.loading && !result ? <BandSkeleton label="Loading your executive summary" /> : !history.data ? null : (
    <KpiBand
      label="Executive summary"
      intro={{
        title: "Executive Summary",
        description: "Your overall performance, readiness and next best actions at a glance",
        note: latest ? "Illustrative estimates" : "No graded test yet",
      }}
      items={summaryItems(result, confidence, waiting)}
      basis={basisLine}
    />
  );

  const recent = (sheets.data ?? []).slice(0, 3);
  const recentContext = sharedSheetContext(recent);
  const recentDescription = allProvisional(recent) && recent.every((s) => s.origin !== "student")
    ? "Provisional until your teacher releases them."
    : "Your latest graded papers and tests.";
  const milestone = [...(assignments.data ?? [])].filter(isOpen).sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"))[0];
  const grading = (sheets.data ?? []).filter(inFlight).length;
  const recentPanel = (
    <Panel
      id="results"
      icon={FileText}
      title="Latest Reports"
      description={`${recentDescription}${recentContext ? ` ${recentContext}.` : ""}`}
      action={
        (sheets.data?.length ?? 0) > recent.length ? (
          <Link href={routes.student.reports} className={cn(link, tapTarget, "text-xs")}>
            {`All ${sheets.data?.length} reports`}
          </Link>
        ) : null
      }
      flush
    >
      <SheetsTable
        sheets={sheets.data ? recent : null}
        history={all}
        contextInDescription
        loading={!sheets.data && sheets.loading}
        caption="Your latest reports"
        error={
          !sheets.data && sheets.error ? (
            <ErrorState what="Could not load your reports." onRetry={() => void sheets.reload()} retrying={sheets.loading} detail={errorMessage(sheets.error)} />
          ) : undefined
        }
        empty={<p className="text-dense text-fg-muted">Nothing uploaded or taken yet. Reports appear here once a sheet is graded.</p>}
      />
    </Panel>
  );

  const reportError =
    latest && report.error && !report.data ? (
      <Notice
        tone="warn"
        action={
          <Button size="sm" busy={report.loading} onClick={() => void report.reload()}>
            Try again
          </Button>
        }
      >
        Your latest report did not load. {errorMessage(report.error)}
      </Notice>
    ) : null;

  let body;
  if (view) {
    const back = (
      <Link href={viewHref(null)} scroll={false} className={cn(link, tapTarget, "inline-flex items-center gap-1.5 text-dense")}>
        <ArrowLeft aria-hidden className="size-4" strokeWidth={1.75} />
        Back to overview
      </Link>
    );
    body = (
      <div className="space-y-3">
        {back}
        {view === "exam" ? <ExamPanel result={result} matrix={matrix} matrixPending={matrixPending} history={all} historyReady={Boolean(history.data)} pending={pending} full /> : null}
        {view === "topics" ? <TopicsPanel result={result} matrix={matrix} matrixPending={matrixPending} history={all} pending={pending} full /> : null}
        {view === "roi" ? <RoiPanel result={result} pending={pending} full /> : null}
        {view === "errors" ? <ErrorsPanel result={result} pending={pending} full /> : null}
        {view === "plan" ? <PlanView result={result} pending={pending} actions={actions.pending} completed={actions.completed} /> : null}
        {view === "trend" ? (
          <>
            <TrendPanel series={series} latest={latest} previous={previous} graded={papers.length} pending={pending} full />
            {history.data ? <AllTests papers={papers} /> : <PanelSkeleton rows={4} label="Loading your graded tests" />}
          </>
        ) : null}
      </div>
    );
  } else {
    body = (
      <div className="grid items-start gap-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(205px,16.7%)]">
        <div className="grid min-w-0 gap-3">
          {history.data && !latest ? <StartPanel firstUse /> : null}
          <div className="grid gap-3 min-[701px]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] min-[1101px]:grid-cols-[minmax(0,0.94fr)_minmax(0,1.26fr)_minmax(0,0.9fr)]">
            <ExamPanel result={result} matrix={matrix} matrixPending={matrixPending} history={all} historyReady={Boolean(history.data)} pending={pending} />
            <TopicsPanel result={result} matrix={matrix} matrixPending={matrixPending} history={all} pending={pending} />
            <RoiPanel result={result} pending={pending} className="min-[701px]:max-[1100px]:col-span-2" />
          </div>
          <div className="grid gap-3 min-[701px]:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,0.99fr)_minmax(0,1.08fr)_minmax(0,1.01fr)]">
            <StrengthsPanel result={result} pending={pending} />
            <ErrorsPanel result={result} pending={pending} />
            <StudyTimePanel result={result} pending={pending} className="min-[701px]:max-[1100px]:col-span-2" />
          </div>
          <div className="grid gap-3 min-[701px]:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,1.38fr)_minmax(0,1.05fr)_minmax(0,0.67fr)]">
            <TrendPanel series={series} latest={latest} previous={previous} graded={papers.length} pending={pending} />
            <TakeawaysPanel result={result} pending={pending} />
            <DownloadPanel result={result} pending={pending} className="min-[701px]:max-[1100px]:col-span-2" />
          </div>
          {latest ? (
            <div className="grid gap-3 min-[701px]:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1.2fr)_minmax(0,0.95fr)]">
              <StartPanel firstUse={false} className="min-[701px]:max-[1100px]:col-span-2" />
              {recentPanel}
              {confidence ? (
                <ConfidencePanel confidence={confidence} showAction={false} />
              ) : confidence === undefined ? (
                <PanelSkeleton rows={3} label="Loading confidence in assessment" />
              ) : null}
            </div>
          ) : !sheets.data || grading || (sheets.data?.length ?? 0) > 0 ? (
            recentPanel
          ) : null}
        </div>
        <aside aria-label="Your plan and what is next" className="grid min-w-0 content-start gap-3 min-[701px]:max-[1100px]:grid-cols-2">
          <PersonalPlanPanel result={result} pending={pending} completed={actions.completed} />
          <DeprioritisePanel result={result} pending={pending} />
          <MilestonePanel assignments={assignments.data} assignment={milestone ?? null} result={result} loading={!assignments.data && assignments.loading} error={!assignments.data ? assignments.error : null} onRetry={() => void assignments.reload()} pending={pending} />
          <DuePanel assignments={assignments} actions={actions.pending} studentKey={me.studentKey} skipId={milestone?.assignment_id} openOnly limit={2} />
        </aside>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {header}
      {notices}
      {!history.data && history.error ? (
        <Panel icon={FileText} title="Your Results">
          <ErrorState what="Could not load your results." onRetry={() => void history.reload()} retrying={history.loading} detail={errorMessage(history.error)} />
        </Panel>
      ) : null}
      {reportError}
      {latest && basis === null && !report.error ? (
        <Notice tone="info" action={<Button size="sm" busy={report.loading} onClick={() => void report.reload()}>Retry</Button>}>
          Your latest report is not ready yet.
        </Notice>
      ) : null}
      {band}
      {pending.loading ? <SlowResults onRetry={retryResults} /> : null}
      <ViewTabs view={view} />
      {body}
      {grading ? (
        <p role="status" className="sr-only">
          {plural(grading, "sheet")} still being graded.
        </p>
      ) : null}
      {pending.loading ? (
        <p role="status" className="sr-only">
          Loading your latest report.
        </p>
      ) : null}
      <footer className="pt-1 text-xs text-fg-muted">
        {user.demo ? "Demo · " : ""}
        {user.name} · {user.exam} {user.examYear} · {user.batchLabel} · Illustrative estimates, not validated predictions.
      </footer>
    </div>
  );
}
