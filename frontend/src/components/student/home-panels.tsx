"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  BookOpen,
  ChartColumn,
  CircleCheck,
  Clock,
  Download,
  ExternalLink,
  LayoutGrid,
  Lightbulb,
  Printer,
  Scale,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";
import { DataTable as ChartTable, LineChart, Quadrant, type QuadrantPoint } from "@/components/charts";
import { StudyTimeTable, SubjectDot, fmt1, subjectColor, subjectHours, subjectSlot } from "@/components/plan/plan-parts";
import {
  Button,
  DataTable,
  Donut,
  ErrorState,
  LinkButton,
  Notice,
  Panel,
  Progress,
  Skeleton,
  Tag,
  buttonClass,
  link,
  tapTarget,
  type DataTableColumn,
} from "@/components/ui";
import { plural } from "@/lib/format";
import { errorMessage } from "@/lib/api";
import { myReportPdfUrl } from "@/lib/me-api";
import { routes } from "@/lib/routes";
import type { HistoryEntry, Result, WeightageMatrix } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtDate, marks, pct, signedMarks, testName } from "./format";
import {
  CRITICAL,
  NEET_MARKS,
  NEET_SECTIONS,
  RISK_LABEL,
  RISK_TONE,
  evidenceOf,
  outcomes,
  patternRows,
  round1,
  stepText,
  strengthsAndGaps,
  syllabusCoverage,
  topicRows,
  type HomeView,
  type PatternRow,
  type TopicRow,
} from "./home-data";

/** Link to one of the home's views (?view=), keeping the scroll position. */
export const viewHref = (view: HomeView | null) => (view ? `${routes.student.home}?view=${view}` : routes.student.home);

/** How a panel without its report behaves: skeleton lines while loading, else one line and one action. */
export interface Pending {
  loading: boolean;
  /** Replaces the panel's own empty line (the latest report is held, still grading or failed to load). */
  note: string | null;
  /** The one action of an empty panel (before the first graded test). */
  action: ReactNode;
}

function Waiting({ pending, text }: { pending: Pending; text: ReactNode }) {
  if (pending.loading) {
    return (
      <div aria-hidden className="space-y-2">
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-4/5" />
        <Skeleton className="h-6 w-2/3" />
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <p className="text-dense text-fg-muted">{pending.note ?? text}</p>
      {pending.note ? null : pending.action}
    </div>
  );
}

/** The muted line under a panel's content, with an optional chip ("View all"). */
function Note({ children, action, className }: { children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted", className)}>
      {children ? <span>{children}</span> : null}
      {action}
    </div>
  );
}

function ViewChip({ view, children }: { view: HomeView; children: ReactNode }) {
  return (
    <Link href={viewHref(view)} scroll={false} className={cn(link, tapTarget, "text-xs")}>
      {children}
    </Link>
  );
}

interface MatrixPending {
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}

function SyllabusWaiting({ loading, state, note }: { loading: boolean; state?: MatrixPending; note?: string | null }) {
  if (loading) return <div aria-busy="true" className="mt-2"><Skeleton className="h-5 w-4/5" /><span role="status" className="sr-only">Loading syllabus coverage</span></div>;
  if (state?.error) return <ErrorState what="Could not load the syllabus chapter list." onRetry={state.onRetry} retrying={state.loading} detail={errorMessage(state.error)} />;
  return <p className="text-dense text-fg-muted">{note ?? "The syllabus chapter list could not be loaded."}</p>;
}

// ---------------------------------------------------------------- Exam structure and weightage
export function ExamPanel({
  result,
  matrix,
  matrixPending,
  history,
  historyReady = true,
  pending,
  full = false,
  className,
}: {
  result: Result | null;
  matrix: WeightageMatrix | null;
  matrixPending?: MatrixPending;
  history: HistoryEntry[];
  historyReady?: boolean;
  pending?: Pending;
  full?: boolean;
  className?: string;
}) {
  const coverage = historyReady ? syllabusCoverage(matrix, history) : null;
  const coverageLoading = Boolean(matrixPending?.loading || (!historyReady && pending?.loading));
  const paper = (result?.subject_rollup ?? []).filter((s) => s.max_marks > 0);
  const differs =
    paper.length > 0 &&
    (paper.length !== NEET_SECTIONS.length || paper.some((s) => s.max_marks !== 180 || !subjectSlot(s.subject)));
  const donut = (
    <Donut
      segments={NEET_SECTIONS.map((s) => ({ label: s.subject, value: s.marks, color: subjectColor(s.subject) }))}
      centre={{ value: String(NEET_MARKS), label: "Marks" }}
      size={full ? 168 : 132}
      legend
      label="NEET marks by subject"
    />
  );
  if (!full) {
    return (
      <Panel icon={BookOpen} title="Exam Structure & Weightage" description="NEET · 180 questions · +4 / −1" className={className}>
        {donut}
        <Note action={<ViewChip view="exam">Details</ViewChip>}>
          {differs ? `This paper: ${paper.map((s) => `${s.subject} ${marks(s.max_marks)}`).join(" · ")} marks.` : "45 questions per subject."}
          {coverage ? ` ${coverage.assessed} of ${coverage.chapters} syllabus chapters assessed so far.` : ""}
        </Note>
        {!coverage ? <SyllabusWaiting loading={coverageLoading} state={matrixPending} note={!historyReady ? pending?.note : null} /> : null}
      </Panel>
    );
  }
  const rollup = (subject: string) => paper.find((s) => subjectSlot(s.subject) === subjectSlot(subject))?.pct ?? null;
  const sections: DataTableColumn<(typeof NEET_SECTIONS)[number]>[] = [
    {
      key: "subject",
      header: "Subject",
      cell: (s) => (
        <span className="inline-flex items-center gap-1.5">
          <SubjectDot subject={s.subject} />
          {s.subject}
        </span>
      ),
    },
    { key: "questions", header: "Questions", align: "right", cell: (s) => s.questions },
    { key: "marks", header: "Marks", align: "right", cell: (s) => s.marks },
    { key: "share", header: "Share", align: "right", cell: (s) => `${Math.round((100 * s.marks) / NEET_MARKS)}%` },
    {
      key: "latest",
      header: "Your latest",
      align: "right",
      cell: (s) => {
        const value = rollup(s.subject);
        return value === null ? pending?.loading ? <Skeleton className="ml-auto h-4 w-14" /> : <span className="text-fg-muted">Not on this paper</span> : pct(value);
      },
    },
  ];
  return (
    <Panel
      icon={BookOpen}
      title="Exam Structure & Weightage"
      description="How NEET is built, and how much of the syllabus your graded papers have covered so far."
      className={className}
    >
      <div className="grid items-center gap-5 min-[1101px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        {donut}
        <DataTable dense columns={sections} rows={NEET_SECTIONS} rowKey={(s) => s.subject} caption="NEET sections" />
      </div>
      {differs ? (
        <Notice tone="info" className="mt-4">
          Your latest paper was built differently: {paper.map((s) => `${s.subject} ${marks(s.max_marks)}`).join(" · ")} marks.
        </Notice>
      ) : null}
      <h3 className="mt-5 mb-2 text-sm font-bold text-heading">Syllabus covered by your graded papers</h3>
      {coverage ? (
        <ul className="grid gap-3 sm:grid-cols-3">
          {coverage.subjects.map((s) => (
            <li key={s.subject} className="rounded-control border border-line-soft bg-surface p-3">
              <p className="flex items-center gap-1.5 text-dense font-bold text-heading">
                <SubjectDot subject={s.subject} />
                {s.subject}
              </p>
              <p className="my-1 text-figure font-extrabold tabular-nums text-heading">
                {s.assessed}
                <span className="text-sm font-normal text-fg-muted">/{s.chapters} chapters</span>
              </p>
              <Progress value={s.assessed} max={s.chapters || 1} label={`${s.subject}: chapters assessed`} className="[&>p]:sr-only" />
            </li>
          ))}
        </ul>
      ) : (
        <SyllabusWaiting loading={coverageLoading} state={matrixPending} note={!historyReady ? pending?.note : null} />
      )}
      <Note>
        Chapters no paper has tested yet are not assessed, which is not the same as weak.
        {matrix && !matrix.illustrative ? " Chapter weights are measured from recent NEET papers." : ""}
      </Note>
    </Panel>
  );
}

// ---------------------------------------------------------------- syllabus coverage and accuracy
function AccuracyCell({ row }: { row: TopicRow }) {
  return (
    <div className="flex min-w-[4.5rem] items-center gap-2">
      <div aria-hidden className="min-w-0 flex-1">
        <Progress value={row.mastery} tone={row.mastery >= 70 ? "green" : "lime"} />
      </div>
      <span className={cn("w-9 shrink-0 text-right whitespace-nowrap tabular-nums", row.mastery < CRITICAL && "font-bold text-bad-700")}>{pct(row.mastery)}</span>
    </div>
  );
}

function topicColumns(full: boolean): DataTableColumn<TopicRow>[] {
  const cols: (DataTableColumn<TopicRow> | null)[] = [
    {
      key: "topic",
      header: "Topic",
      className: "min-w-[9rem]",
      cell: (r) => <span className="line-clamp-2" title={r.topic}>{r.topic}</span>,
      sortValue: full ? (r) => r.topic : undefined,
    },
    full
      ? {
          key: "subject",
          header: "Subject",
          hideBelow: "md",
          cell: (r) => (
            <span className="inline-flex items-center gap-1.5">
              <SubjectDot subject={r.subject} />
              {r.subject}
            </span>
          ),
          sortValue: (r) => r.subject,
        }
      : null,
    { key: "weight", header: "Weight", align: "right", className: "whitespace-nowrap", cell: (r) => `${Math.round(r.weight)}%`, sortValue: full ? (r) => r.weight : undefined },
    full ? { key: "n", header: "Questions", align: "right", hideBelow: "lg", cell: (r) => r.n, sortValue: (r) => r.n } : null,
    full ? { key: "attempted", header: "Attempted", align: "right", hideBelow: "lg", cell: (r) => pct(r.attempted), sortValue: (r) => r.attempted } : null,
    { key: "accuracy", header: "Accuracy", label: "Accuracy", className: "min-w-[4.5rem]", cell: (r) => <AccuracyCell row={r} />, sortValue: full ? (r) => r.mastery : undefined },
    full ? {
      key: "confidence",
      header: "Confidence in Assessment",
      cell: (r) => {
        const e = evidenceOf(r.n);
        return (
          <Tag tone={e.tone} title={`From ${plural(r.n, "question")}`}>
            {e.label}
          </Tag>
        );
      },
      sortValue: (r) => r.n,
    } : null,
    full ? { key: "step", header: "Next step", hideBelow: "md", cell: (r) => stepText(r.step, r.mastery) } : null,
  ];
  return cols.filter((c): c is DataTableColumn<TopicRow> => c !== null);
}

export function TopicsPanel({
  result,
  matrix,
  matrixPending,
  history,
  pending,
  full = false,
  className,
}: {
  result: Result | null;
  matrix: WeightageMatrix | null;
  matrixPending?: MatrixPending;
  history: HistoryEntry[];
  pending: Pending;
  full?: boolean;
  className?: string;
}) {
  const title = full ? "Topic Performance" : "Syllabus Coverage & Accuracy";
  if (!result) {
    return (
      <Panel icon={ChartColumn} title={title} className={className}>
        <Waiting pending={pending} text="Chapter accuracy appears after your first graded test." />
      </Panel>
    );
  }
  const rows = topicRows(result);
  const shown = full ? rows : rows.slice(0, 5);
  const coverage = syllabusCoverage(matrix, history);
  return (
    <Panel
      icon={ChartColumn}
      title={title}
      description={
        full
          ? `Every chapter on ${testName(result.rubric.name)}, by return on study time. Confidence is how many questions stand behind each figure.`
          : undefined
      }
      className={className}
    >
      <DataTable
        dense
        stack="never"
        columns={topicColumns(full)}
        rows={shown}
        rowKey={(r) => `${r.subject}|${r.topic}`}
        caption={full ? "Every assessed chapter" : "Top chapters by return on study time"}
        empty={<p className="text-dense text-fg-muted">No chapter could be placed on this paper.</p>}
      />
      <Note action={!full && rows.length > shown.length ? <ViewChip view="topics">View all</ViewChip> : null}>
        {full ? `${plural(rows.length, "chapter")} assessed.` : `Top ${shown.length} of ${plural(rows.length, "chapter")}.`}
        {coverage ? ` Syllabus: ${coverage.assessed} of ${coverage.chapters} chapters assessed so far.` : ""}
        {full ? " Weight is the chapter's average share of NEET marks." : ""}
      </Note>
      {!coverage && matrixPending ? <SyllabusWaiting loading={matrixPending.loading} state={matrixPending} /> : null}
    </Panel>
  );
}

// ---------------------------------------------------------------- ROI matrix
const CORNERS = { topLeft: "Quick wins", topRight: "Priority", bottomLeft: "Deprioritize", bottomRight: "Maintain" };

export function RoiPanel({ result, pending, full = false, className }: { result: Result | null; pending: Pending; full?: boolean; className?: string }) {
  const title = "Priority for final exam preparation";
  if (!result) {
    return (
      <Panel icon={LayoutGrid} title={title} className={className}>
        <Waiting pending={pending} text="Your chapters are placed by exam weight and gap once a test is graded." />
      </Panel>
    );
  }
  const plan = result.study_plan;
  const ranked = [...plan.topics].sort((a, b) => b.roi - a.roi || a.mastery - b.mastery || a.topic.localeCompare(b.topic));
  const shown = full ? ranked : ranked.slice(0, 5);
  const gap = (t: (typeof ranked)[number]) => Math.max(0, (t.target_mastery || 85) - t.mastery);
  const maxX = Math.max(0, ...shown.map((t) => t.exam_marks));
  const xDomain: [number, number] = [0, Math.max(10, Math.ceil(maxX * 1.25))];
  const yMax = Math.max(30, ...shown.map(gap));
  const points: QuadrantPoint[] = shown.map((t, i) => ({ label: t.topic, x: t.exam_marks, y: gap(t), subject: t.subject, tag: i + 1 }));
  const chart = shown.length ? (
    <Quadrant
      points={points}
      xLabel="Exam weight (average NEET marks)"
      yLabel="Gap to 85% mastery"
      xUnit=""
      yUnit=" pts"
      xDomain={xDomain}
      yDomain={[0, Math.ceil(yMax / 5) * 5]}
      xSplit={(xDomain[0] + xDomain[1]) / 2}
      ySplit={15}
      corners={CORNERS}
      table={!full}
    />
  ) : (
    <p className="text-dense text-fg-muted">No chapter on this paper needs a place in the plan.</p>
  );
  if (!full) {
    return (
      <Panel icon={LayoutGrid} title={title} className={className}>
        {chart}
        <Note action={<ViewChip view="roi">Details</ViewChip>}>
          {shown.length ? `Numbers are priority ranks. Top: ${ranked.slice(0, 3).map((t) => t.topic).join(", ")}.` : null}
        </Note>
      </Panel>
    );
  }
  const columns: DataTableColumn<(typeof ranked)[number]>[] = [
    { key: "rank", header: "#", align: "right", cell: (t) => ranked.indexOf(t) + 1, sortValue: (t) => ranked.indexOf(t) },
    {
      key: "topic",
      header: "Topic",
      className: "min-w-[11rem]",
      cell: (t) => (
        <span className="flex min-w-0 items-start gap-1.5" title={`${t.subject}: ${t.topic}`}>
          <span className="mt-1 shrink-0"><SubjectDot subject={t.subject} /></span>
          <span className="line-clamp-2"><span className="sr-only">{t.subject}: </span>{t.topic}</span>
        </span>
      ),
      sortValue: (t) => t.topic,
    },
    { key: "roi", header: "Priority", align: "right", className: "whitespace-nowrap tabular-nums", cell: (t) => t.roi.toFixed(2), sortValue: (t) => t.roi },
    { key: "mastery", header: "Mastery", align: "right", className: "whitespace-nowrap tabular-nums", cell: (t) => pct(t.mastery), sortValue: (t) => t.mastery },
    { key: "weight", header: "NEET marks", align: "right", className: "whitespace-nowrap tabular-nums", cell: (t) => fmt1(t.exam_marks), sortValue: (t) => t.exam_marks },
    { key: "gain", header: "Gain", align: "right", className: "whitespace-nowrap tabular-nums", cell: (t) => `+${fmt1(t.gain_marks)}`, sortValue: (t) => t.gain_marks },
    { key: "hours", header: "Hours", align: "right", className: "whitespace-nowrap tabular-nums", cell: (t) => (t.allocated_hours > 0 ? `${fmt1(t.allocated_hours)} h` : "—"), sortValue: (t) => t.allocated_hours },
  ];
  return (
    <Panel
      icon={LayoutGrid}
      title={title}
      description="Each chapter by its weight in NEET and its gap to 85%. Numbers are ranks by return per study hour."
      className={className}
    >
      <div className="grid gap-5 min-[1280px]:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] min-[1280px]:items-start">
        <div className="w-full min-w-0 max-[1279px]:max-w-3xl">{chart}</div>
        <DataTable dense columns={columns} rows={ranked} rowKey={(t) => `${t.subject}|${t.topic}`} caption="Chapters by return on study time" />
      </div>
      {plan.explanation ? (
        <Notice tone="info" title="How priority is worked out" className="mt-4">
          <p>{plan.explanation.formula.replace(/^ROI\b/, "Priority index")}</p>
          <p className="mt-1 text-fg-muted">
            {plan.explanation.topic}: {plan.explanation.arithmetic}
          </p>
        </Notice>
      ) : null}
      <Note>
        {plan.strategy_title ? `${plan.strategy_title}. ` : ""}
        {plan.calibrated ? "" : "Illustrative: effort hours are planning estimates, not measured for you."}
      </Note>
    </Panel>
  );
}

// ---------------------------------------------------------------- strengths and gaps
export function StrengthsPanel({ result, pending, className }: { result: Result | null; pending: Pending; className?: string }) {
  if (!result) {
    return (
      <Panel icon={Scale} title="Strengths & Gaps" className={className}>
        <Waiting pending={pending} text="Your strongest and weakest chapters show after a graded test." />
      </Panel>
    );
  }
  const { strengths, gaps } = strengthsAndGaps(result);
  const box = (kind: "strength" | "gap") => {
    const items = (kind === "strength" ? strengths : gaps).slice(0, 3);
    const ok = kind === "strength";
    const Icon = ok ? CircleCheck : TriangleAlert;
    return (
      <div className={cn("min-w-0 rounded-control border p-2.5", ok ? "border-ok-50 bg-ok-50/50" : "border-warn-50 bg-warn-50/40")}>
        <h3 className={cn("mb-1.5 flex items-center gap-1 whitespace-nowrap text-xs font-bold", ok ? "text-ok-600" : "text-warn-700")}>
          <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
          <span className="min-w-0 truncate" title={ok ? "Strength Areas" : "Weakness Areas"}>{ok ? "Strength Areas" : "Weakness Areas"}</span>
        </h3>
        {items.length ? (
          <ul className="space-y-1">
            {items.map((t) => (
              <li key={`${t.subject}|${t.topic}`} className="flex items-baseline gap-1.5 text-dense leading-snug">
                <span aria-hidden className={cn("size-1.5 shrink-0 translate-y-[-1px] rounded-full", ok ? "bg-ok-500" : "bg-warn-500")} />
                <span className="min-w-0 line-clamp-2" title={`${t.topic} (${pct(t.mastery)})`}>
                  <span className="font-semibold text-heading">{t.topic}</span> <span className="text-fg-muted tabular-nums">({pct(t.mastery)})</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-fg-muted">{ok ? "No chapter at 70% yet." : "No chapter below 70%."}</p>
        )}
      </div>
    );
  };
  return (
    <Panel icon={Scale} title="Strengths & Gaps" className={className}>
      <div className="@container">
        <div className="grid gap-2 @sm:grid-cols-2">
          {box("strength")}
          {box("gap")}
        </div>
      </div>
      <Note action={<ViewChip view="topics">View all topics</ViewChip>}>Mastery bands: strength 70% or more · gap below 70%.</Note>
    </Panel>
  );
}

// ---------------------------------------------------------------- error pattern intelligence
export function ErrorsPanel({ result, pending, full = false, className }: { result: Result | null; pending: Pending; full?: boolean; className?: string }) {
  const title = "Error Pattern Intelligence";
  if (!result) {
    return (
      <Panel icon={TriangleAlert} title={title} className={className}>
        <Waiting pending={pending} text="Wrong and skipped answers are broken down once a test is graded." />
      </Panel>
    );
  }
  const o = outcomes(result);
  const rows = patternRows(result);
  const columns: DataTableColumn<PatternRow>[] = [
    { key: "label", header: "Pattern", cell: (r) => r.label },
    { key: "figure", header: "Figure", cell: (r) => r.figure },
    {
      key: "impact",
      header: "Impact",
      cell: (r) => (r.impact ? <Tag tone={RISK_TONE[r.impact]}>{RISK_LABEL[r.impact]}</Tag> : <Tag>None</Tag>),
    },
  ];
  const donut = (
    <Donut
      segments={[
        { label: "Right", value: o.right, color: "right" },
        { label: "Wrong", value: o.wrong, color: "wrong" },
        { label: "Blank", value: o.blank, color: "blank" },
      ]}
      centre={{ value: String(o.lost), label: "Lost" }}
      size={full ? 150 : 96}
      legend
      label="Answers by outcome"
    />
  );
  const accuracy = o.attempted ? Math.round((100 * o.right) / o.attempted) : null;
  if (!full) {
    return (
      <Panel icon={TriangleAlert} title={title} className={className}>
        {donut}
        <DataTable dense stack="never" columns={columns} rows={rows} rowKey={(r) => r.key} caption="Answer patterns" className="mt-2.5" />
        <Note action={<ViewChip view="errors">Details</ViewChip>}>
          {o.wrong} wrong / {o.blank} blank{accuracy !== null ? ` · right when answered ${accuracy}%` : ""}.
        </Note>
      </Panel>
    );
  }
  const subjects = result.subject_rollup;
  const subjectColumns: DataTableColumn<(typeof subjects)[number]>[] = [
    {
      key: "subject",
      header: "Subject",
      cell: (s) => (
        <span className="inline-flex items-center gap-1.5">
          <SubjectDot subject={s.subject} />
          {s.subject}
        </span>
      ),
    },
    { key: "wrong", header: "Wrong", align: "right", cell: (s) => s.wrong ?? s.zero },
    { key: "blank", header: "Blank", align: "right", cell: (s) => s.blank_scorable ?? s.blank },
    {
      key: "accuracy",
      header: "Right when answered",
      align: "right",
      cell: (s) => (typeof s.accuracy_attempted === "number" ? pct(100 * s.accuracy_attempted) : "—"),
    },
    { key: "penalty", header: "Marks lost to −1", align: "right", hideBelow: "md", cell: (s) => (typeof s.penalty === "number" ? marks(s.penalty) : "—") },
  ];
  const advice = rows.filter((r) => r.note && r.impact && r.impact !== "low");
  return (
    <Panel
      icon={TriangleAlert}
      title={title}
      description="Where the marks went on your latest paper. Causes are read from your answer patterns, not from a teacher's diagnosis."
      className={className}
    >
      <div className="grid items-start gap-5 min-[1101px]:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="min-w-0 space-y-3">
          {donut}
          <DataTable dense stack="never" columns={columns} rows={rows} rowKey={(r) => r.key} caption="Answer patterns" />
        </div>
        <DataTable dense columns={subjectColumns} rows={subjects} rowKey={(s) => s.subject} caption="Wrong and blank answers by subject" />
      </div>
      {advice.length ? (
        <ul className="mt-4 space-y-2">
          {advice.map((r) => (
            <li key={r.key}>
              <Notice tone={r.impact === "high" ? "warn" : "info"} title={r.label}>
                {r.note}
              </Notice>
            </li>
          ))}
        </ul>
      ) : null}
      <Note>
        {o.wrong} wrong / {o.blank} blank of {plural(result.outcome_counts.total_questions, "question")}
        {accuracy !== null ? ` · right when answered ${accuracy}%` : ""}.
      </Note>
    </Panel>
  );
}

// ---------------------------------------------------------------- study time
export function StudyTimePanel({ result, pending, className }: { result: Result | null; pending: Pending; className?: string }) {
  const title = "Study Time Optimization";
  if (!result) {
    return (
      <Panel icon={Clock} title={title} className={className}>
        <Waiting pending={pending} text="Weekly hours are split by subject once your plan is built." />
      </Panel>
    );
  }
  const plan = result.study_plan;
  const { spare } = subjectHours(plan);
  return (
    <Panel icon={Clock} title={title} className={className}>
      <StudyTimeTable plan={plan} compact />
      <Note action={<ViewChip view="plan">Study plan</ViewChip>}>
        {fmt1(plan.study_hours)} h weekly budget · Priority-adjusted{spare >= 0.5 ? ` · ${fmt1(spare)} h spare` : ""}.
      </Note>
    </Panel>
  );
}

// ---------------------------------------------------------------- mock trend
/** Short x labels ("3 Dec"), numbered when two tests share a day. */
function trendLabels(series: HistoryEntry[]): string[] {
  return series.map((p, i) => {
    const day = fmtDate(p.date).replace(/ \d{4}$/, "");
    return series.findIndex((q, j) => j < i && fmtDate(q.date) === fmtDate(p.date)) >= 0 ? `${day} (${i + 1})` : day;
  });
}

/** "Improving by 10.3 pp", "Down 4 pp" or "Steady" (changes under half a point). */
export function trendWords(change: number): string {
  return change > 0.5 ? `Improving by ${round1(change)} pp` : change < -0.5 ? `Down ${round1(-change)} pp` : "Steady";
}

export function TrendPanel({
  series,
  latest,
  previous,
  graded,
  pending,
  full = false,
  className,
}: {
  series: HistoryEntry[];
  latest: HistoryEntry | null;
  previous: HistoryEntry | null;
  graded: number;
  pending: Pending;
  full?: boolean;
  className?: string;
}) {
  const title = "Mock Test Trend & Readiness";
  if (!latest) {
    return (
      <Panel icon={TrendingUp} title={title} className={className}>
        <Waiting pending={pending} text="Your score line starts with your first graded test." />
      </Panel>
    );
  }
  const labels = trendLabels(series);
  const insight = (
    <>
      <strong className="mb-1 flex items-center gap-1 text-ok-600">
        <TrendingUp aria-hidden className="size-3.5" strokeWidth={2} />
        Trend Insight
      </strong>
      {previous ? (
        <>{trendWords(latest.pct - previous.pct)} since {fmtDate(previous.date)}: {signedMarks(latest.score - previous.score)} marks.</>
      ) : (
        <>One test of this kind so far ({pct(latest.pct)}). Take another to see a trend.</>
      )}
    </>
  );
  const table = {
    columns: ["Test", "Date", "Score", "%"],
    rows: series.map((p) => [testName(p.rubric_name), fmtDate(p.date), `${marks(p.score)}/${marks(p.total_marks)}`, pct(p.pct)]),
  };
  return (
    <Panel
      icon={TrendingUp}
      title={full ? "Mock Trend" : title}
      description={full ? "Tests of the same length and subjects as your latest, so a change means something." : undefined}
      className={className}
    >
      {series.length >= 2 ? (
        <>
          <LineChart
            series={[{ name: "Score", series: 1, points: series.map((p, i) => ({ x: labels[i], y: Math.round(p.pct) })) }]}
            yDomain={[0, 100]}
            unit="%"
            insight={insight}
          />
          <ChartTable table={table} />
        </>
      ) : (
        <div className="rounded-[9px] border border-line-soft bg-ok-50/40 p-3 text-dense text-heading">{insight}</div>
      )}
      <Note action={full ? <LinkButton href={routes.student.progress} size="sm">Performance trend</LinkButton> : <ViewChip view="trend">Details</ViewChip>}>
        {plural(graded, "graded test")}
        {series.length < graded ? ` · ${series.length} like your latest` : ""}. Different questions each time, so small changes can be noise.
      </Note>
    </Panel>
  );
}

// ---------------------------------------------------------------- key takeaways
export function TakeawaysPanel({ result, pending, className }: { result: Result | null; pending: Pending; className?: string }) {
  const title = "Key Takeaways & Next Actions";
  if (!result) {
    return (
      <Panel icon={Lightbulb} title={title} className={className}>
        <Waiting pending={pending} text="Your key takeaways are written from your first graded test." />
      </Panel>
    );
  }
  const insights = (result.key_insights ?? []).map((k) => ({ key: k.id, head: k.headline, detail: k.detail }));
  const fallback = (result.student_summary ?? []).map((line, i) => ({ key: `s${i}`, head: line, detail: "" }));
  const next = result.focus_topics?.rows[0];
  const items = [...(insights.length ? insights : fallback)].slice(0, next ? 2 : 3);
  if (next) items.push({ key: "next", head: `Next: ${next.topic}`, detail: next.what_to_study.replace(/\s*\((?:Q\d+(?:,\s*)?)+(?:,?\s*…)?\)/g, "") });
  return (
    <Panel icon={Lightbulb} title={title} className={className}>
      {items.length ? (
        <ul className="space-y-2">
          {items.map((t) => (
            <li key={t.key} className="flex items-start gap-2 text-dense leading-snug">
              <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-series-context" />
              <span className="min-w-0">
                <span className="line-clamp-2 font-semibold text-heading" title={t.head}>{t.head}</span>
                {t.detail ? <span className="line-clamp-1 text-xs text-fg-muted" title={t.detail}>{t.detail}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-dense text-fg-muted">No takeaways on this report.</p>
      )}
      <Note action={<Link href={routes.student.report(result.submission.id)} className={cn(link, tapTarget, "text-xs whitespace-nowrap")}>Full report</Link>}>
        All insights and supporting evidence.
      </Note>
    </Panel>
  );
}

// ---------------------------------------------------------------- download and share
export function DownloadPanel({ result, pending, className }: { result: Result | null; pending: Pending; className?: string }) {
  const title = "Download & Share";
  if (!result) {
    return (
      <Panel icon={Download} title={title} className={className}>
        <Waiting pending={pending} text="Your report PDF is ready once a test is graded." />
      </Panel>
    );
  }
  const id = result.submission.id;
  return (
    <Panel icon={Download} title={title} className={className}>
      <div className="grid gap-2 min-[701px]:max-[1100px]:grid-cols-3">
        <a href={myReportPdfUrl(id)} className={cn(buttonClass("primary"), "w-full whitespace-normal text-center")}>
          <Download aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          Download Full Report (PDF)
        </a>
        <Button icon={Printer} onClick={() => window.print()} className="w-full">
          Print Summary
        </Button>
        <LinkButton href={routes.student.report(id)} icon={ExternalLink} className="w-full">
          Open Report
        </LinkButton>
      </div>
      <Note>{testName(result.rubric.name)} · {result.release?.status === "RELEASED" || result.submission.origin === "student" ? "final" : "provisional"}.</Note>
    </Panel>
  );
}
