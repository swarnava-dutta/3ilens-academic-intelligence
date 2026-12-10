"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import Link from "next/link";
import { BookOpen, ChartLine, CircleAlert, Grid2x2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { LineChart, Quadrant, subjectSeries, type QuadrantPoint } from "@/components/charts";
import { Donut, ErrorState, link, Panel, Progress, Skeleton, Tag, tapTarget, td, th, tr, type Tone } from "@/components/ui";
import { errorMessage, getCohortSittings, getCohortView } from "@/lib/api";
import type { Cohort, CohortChapter, CohortSitting } from "@/lib/types";
import { cn } from "@/lib/utils";
import { pctWhole, shortDay, signedPts } from "./format";

/** Class mean below which a chapter needs re-teaching (cohort page RETEACH_LINE). */
const RETEACH_LINE = 60;
/** Class mean below which a chapter is critical (the urgency rule's 40% line). */
const CRITICAL_LINE = 40;
const TOPICS_SHOWN = 5;
const ERRORS_SHOWN = 3;
const TREND_POINTS = 8;

/** The class test the dashboard reads: the newest sitting of 3+ students, else the newest sitting. */
export interface ClassData {
  sittings: CohortSitting[];
  pick: CohortSitting | null;
  cohort: Cohort | null;
}

export async function loadClassData(): Promise<ClassData> {
  const raw = await getCohortSittings();
  const sittings = Array.isArray(raw) ? raw : [];
  const pick = sittings.find((s) => s.is_class) ?? sittings[0] ?? null;
  if (!pick) return { sittings, pick: null, cohort: null };
  const cohort = await getCohortView({ batch_id: pick.batch_id, test_id: pick.test_id });
  return { sittings, pick, cohort };
}

export interface ClassState {
  data: ClassData | null;
  error: unknown;
  loading: boolean;
  onRetry: () => void;
}

/** A Cohort page view of the class test on the dashboard. */
export function cohortHref(staff: ReturnType<typeof staffRoutes>, pick: CohortSitting | null, tab?: string): string {
  return staff.cohort({ batch_id: pick?.batch_id ?? null, rubric_id: pick?.test_id ?? null, tab: tab ?? null });
}

/** Chapters with enough evidence to summarise. */
export function chaptersOf(cohort: Cohort | null): CohortChapter[] {
  return (cohort?.chapters ?? []).filter((c) => !c.suppressed);
}

/** Chapters to re-teach, first first. */
export function reteachChapters(cohort: Cohort | null): CohortChapter[] {
  return chaptersOf(cohort)
    .filter((c) => c.reteach_rank != null)
    .sort((a, b) => (a.reteach_rank ?? 0) - (b.reteach_rank ?? 0));
}

/** Chapters whose class mean is below 40%. */
export function criticalChapters(cohort: Cohort | null): CohortChapter[] {
  return chaptersOf(cohort).filter((c) => c.mean < CRITICAL_LINE);
}

function level(mean: number): { tone: Tone; text: string } {
  if (mean < CRITICAL_LINE) return { tone: "bad", text: "Low" };
  if (mean < RETEACH_LINE) return { tone: "warn", text: "Moderate" };
  return { tone: "ok", text: "High" };
}

const SUBJECT_DOT: Record<string, string> = {
  "1": "bg-series-1",
  "2": "bg-series-2",
  "3": "bg-series-3",
  "4": "bg-series-4",
};

function SubjectDot({ subject }: { subject: string }) {
  return (
    <span
      aria-hidden
      className={cn("size-2 shrink-0 rounded-full [print-color-adjust:exact]", SUBJECT_DOT[String(subjectSeries(subject))] ?? "bg-series-context")}
    />
  );
}

function EmptyClassPanel({ icon: Icon, children, action }: { icon: LucideIcon; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid h-full min-h-40 flex-1 place-items-center text-center">
      <div className="max-w-[30ch] text-balance text-dense text-fg-muted">
        <Icon aria-hidden className="mx-auto mb-3 size-7 shrink-0" strokeWidth={1.75} />
        <p>{children}</p>
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  );
}

function NoClassTest() {
  const staff = useStaffRoutes();
  return (
    <EmptyClassPanel icon={BookOpen} action={
      <Link href={staff.intake()} className={cn(link, tapTarget, "whitespace-nowrap")}>
        Go to Intake
      </Link>
    }>
      No class test graded yet.
    </EmptyClassPanel>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-2 border-t border-line-soft pt-2 text-xs text-fg-muted">{children}</p>;
}

/** Error, loading and "nothing graded" states shared by the class panels; children render the data. */
function ClassGate({
  state,
  what,
  children,
}: {
  state: ClassState;
  what: string;
  children: (data: { cohort: Cohort; pick: CohortSitting; sittings: CohortSitting[] }) => ReactNode;
}) {
  if (!state.data && state.error) {
    return (
      <ErrorState
        what={`Could not load ${what}.`}
        onRetry={state.onRetry}
        retrying={state.loading}
        detail={errorMessage(state.error)}
      />
    );
  }
  if (!state.data) {
    return (
      <div aria-busy="true" className="space-y-2">
        <span role="status" className="sr-only">
          Loading {what}
        </span>
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  const { cohort, pick, sittings } = state.data;
  if (!cohort || !pick) return <NoClassTest />;
  return <>{children({ cohort, pick, sittings })}</>;
}

/** Class mean per chapter: chapters to re-teach first, then the lowest means; five rows. */
export function TopicAccuracy({ state }: { state: ClassState }) {
  const staff = useStaffRoutes();
  return (
    <Panel
      id="topic-accuracy"
      icon={BookOpen}
      title="Topic accuracy"
      description={state.data?.cohort
        ? `Class mean per chapter · ${criticalChapters(state.data.cohort).length} critical below ${CRITICAL_LINE}% · re-teach first`
        : "Class mean per chapter · re-teach first, then lowest"}
      className="scroll-mt-4 flex flex-col"
      bodyClassName="flex flex-1 flex-col"
    >
      <ClassGate state={state} what="the chapters">
        {({ cohort, pick }) => {
          const all = chaptersOf(cohort);
          if (!all.length) return (
            <EmptyClassPanel icon={BookOpen} action={<Link href={cohortHref(staff, pick, "chapters")} className={cn(link, tapTarget, "whitespace-nowrap")}>View chapters</Link>}>
              This test has no chapter breakdown.
            </EmptyClassPanel>
          );
          const shown = [...all]
            .sort((a, b) => (a.reteach_rank ?? Infinity) - (b.reteach_rank ?? Infinity) || a.mean - b.mean)
            .slice(0, TOPICS_SHOWN);
          return (
            <>
              <div className="-mx-1 overflow-x-auto px-1">
                <table className="w-full border-collapse text-left">
                  <caption className="sr-only">Chapters by class mean, with the share of students below {RETEACH_LINE}%</caption>
                  <thead>
                    <tr>
                      <th scope="col" className={th}>
                        Chapter
                      </th>
                      <th scope="col" className={cn(th, "w-[38%] min-w-28")}>
                        Class mean
                      </th>
                      <th scope="col" className={cn(th, "text-right")}>
                        Level
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((c) => {
                      const l = level(c.mean);
                      return (
                        <tr key={c.topic} className={tr}>
                          <th scope="row" className={cn(td, "min-w-32 text-left")}>
                            <span className="block break-words text-heading">{c.topic}</span>
                            <span className="flex items-center gap-1.5 text-xs font-normal text-fg-muted">
                              <SubjectDot subject={c.subject} />
                              {c.subject || "—"} · {c.below_60} of {c.students} below {RETEACH_LINE}%
                            </span>
                          </th>
                          <td className={td}>
                            <span className="flex items-center gap-2">
                              <Progress
                                value={c.mean}
                                tone={c.mean < RETEACH_LINE ? "lime" : "green"}
                                label={`${c.topic}: class mean ${pctWhole(c.mean)}`}
                                className="min-w-0 flex-1 [&>p]:sr-only"
                              />
                              <span aria-hidden className="w-9 shrink-0 text-right">
                                {pctWhole(c.mean)}
                              </span>
                            </span>
                          </td>
                          <td className={cn(td, "text-right")}>
                            <Tag tone={l.tone}>{l.text}</Tag>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Note>
                Top {shown.length} of {all.length} chapters ·{" "}
                <Link href={cohortHref(staff, pick, "chapters")} className={cn(link, tapTarget)}>
                  View all
                </Link>
              </Note>
            </>
          );
        }}
      </ClassGate>
    </Panel>
  );
}

const CORNERS = { topLeft: "Later", topRight: "Keep sharp", bottomLeft: "Revise briefly", bottomRight: "Re-teach" };

/**
 * Chapters placed by their share of NEET marks and the class mean (two or more questions and a
 * weight in the chapter table), split at the median weight and the 60% re-teach line.
 */
export function ReteachMatrix({ state }: { state: ClassState }) {
  const staff = useStaffRoutes();
  return (
    <Panel
      id="reteach-matrix"
      icon={Grid2x2}
      title="Re-teach matrix"
      description={state.data?.cohort
        ? `${reteachChapters(state.data.cohort).length} chapters to re-teach · NEET weight against class mean · lines at the median weight and ${RETEACH_LINE}%`
        : `NEET weight against class mean · lines at the median weight and ${RETEACH_LINE}%`}
      className="scroll-mt-4 flex flex-col"
      bodyClassName="flex flex-1 flex-col"
    >
      <ClassGate state={state} what="the matrix">
        {({ cohort, pick }) => {
          const usable = chaptersOf(cohort).filter((c) => !c.subject_level && c.questions >= 2 && c.neet_weight != null);
          if (usable.length < 3) {
            return (
              <EmptyClassPanel icon={Grid2x2} action={
                <Link href={cohortHref(staff, pick, "chapters")} className={cn(link, tapTarget, "whitespace-nowrap")}>
                  View chapters
                </Link>
              }>
                Too few weighted chapters for a matrix yet.
              </EmptyClassPanel>
            );
          }
          const xs = usable.map((c) => (c.neet_weight ?? 0) * 100).sort((a, b) => a - b);
          const xSplit = xs[Math.floor(xs.length / 2)];
          const first = (c: CohortChapter) => c.mean < RETEACH_LINE && (c.neet_weight ?? 0) * 100 >= xSplit;
          const ordered = [...usable].sort(
            (a, b) =>
              (a.reteach_rank ?? Infinity) - (b.reteach_rank ?? Infinity) ||
              Number(first(b)) - Number(first(a)) || (b.neet_weight ?? 0) - (a.neet_weight ?? 0) || a.mean - b.mean,
          );
          // Dots carry the server's re-teach rank (the "Chapters to re-teach" order); other chapters stay unnumbered.
          const points: QuadrantPoint[] = ordered.map((c) => ({
            label: c.topic,
            x: (c.neet_weight ?? 0) * 100,
            y: c.mean,
            subject: c.subject || undefined,
            tag: c.reteach_rank ?? "",
          }));
          const top = ordered.filter(first);
          return (
            <>
              <Quadrant
                points={points}
                xLabel="Share of NEET marks"
                yLabel="Class mean"
                xSplit={xSplit}
                ySplit={RETEACH_LINE}
                yDomain={[0, 100]}
                corners={CORNERS}
              />
              <Note>
                {top.length
                  ? `Re-teach: ${top
                      .slice(0, 3)
                      .map((c) => c.topic)
                      .join(", ")}${top.length > 3 ? ` and ${top.length - 3} more` : ""}`
                  : `No heavy chapter below ${RETEACH_LINE}%`}{" "}
                ·{" "}
                <Link href={cohortHref(staff, pick, "chapters")} className={cn(link, tapTarget)}>
                  Chapters
                </Link>
              </Note>
            </>
          );
        }}
      </ClassGate>
    </Panel>
  );
}

/** Right, wrong and blank MCQ answers as a donut, then the wrong answers most students shared. */
export function CommonErrors({ state }: { state: ClassState }) {
  const staff = useStaffRoutes();
  return (
    <Panel
      id="common-errors"
      icon={CircleAlert}
      title="Common errors"
      description="MCQ answers of the class · the mistakes most students shared"
      className="scroll-mt-4 flex flex-col"
      bodyClassName="flex flex-1 flex-col"
    >
      <ClassGate state={state} what="the answers">
        {({ cohort, pick }) => {
          const a = cohort.attempt ?? null;
          const errors = [...(cohort.common_errors ?? [])].sort((x, y) => y.count - x.count).slice(0, ERRORS_SHOWN);
          if ((!a || a.mcq_answers === 0) && !errors.length) {
            return (
              <EmptyClassPanel icon={CircleAlert} action={<Link href={cohortHref(staff, pick, "questions")} className={cn(link, tapTarget, "whitespace-nowrap")}>View questions</Link>}>
                This test has no MCQ answers to count.
              </EmptyClassPanel>
            );
          }
          return (
            <div className="flex flex-1 flex-col justify-center">
              {a && a.mcq_answers > 0 ? (
                <Donut
                  size={120}
                  legend
                  label="MCQ answers: right, wrong and left blank"
                  centre={{ value: a.wrong + a.blanks, label: "Errors" }}
                  segments={[
                    { label: "Right", value: a.right, color: "right" },
                    { label: "Wrong", value: a.wrong, color: "wrong" },
                    { label: "Left blank", value: a.blanks, color: "blank" },
                  ]}
                />
              ) : null}
              {errors.length ? (
                <ul aria-label="Most shared wrong answers" className="mt-2 divide-y divide-line-soft border-t border-line-soft">
                  {errors.map((e) => {
                    const share = e.denominator > 0 ? e.count / e.denominator : 0;
                    return (
                      <li key={`${e.question}-${e.error}`} className="flex items-start justify-between gap-2 py-1.5">
                        <span className="min-w-0 text-dense">
                          <span className="font-semibold text-heading">Q{e.question}</span>{" "}
                          <span className="text-fg">{e.topic}</span>
                          <span className="block truncate text-xs text-fg-muted" title={e.error}>
                            {e.error}
                          </span>
                        </span>
                        <Tag tone={share >= 0.5 ? "bad" : "warn"} className="shrink-0 tabular-nums">
                          {e.count}/{e.denominator}
                          <span className="sr-only"> students</span>
                        </Tag>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <Note>
                {a ? `${a.wrong} wrong · ${a.blanks} blank · −${Math.round(a.negative_marks_total)} marks · ` : ""}
                <Link href={cohortHref(staff, pick, "questions")} className={cn(link, tapTarget)}>
                  Questions
                </Link>
              </Note>
            </div>
          );
        }}
      </ClassGate>
    </Panel>
  );
}

/**
 * The batch's class average test by test (3+ students each). Only the latest run of comparable
 * papers is joined; a paper that is not comparable with the one before starts a new line.
 */
export function ClassTrend({ state }: { state: ClassState }) {
  const staff = useStaffRoutes();
  const pick = state.data?.pick ?? null;
  return (
    <Panel
      id="class-trend"
      icon={ChartLine}
      title="Class trend"
      description={pick ? `${pick.batch_name} · class average per test` : "Class average per test"}
      className="scroll-mt-4 flex flex-col"
      bodyClassName="flex flex-1 flex-col"
    >
      <ClassGate state={state} what="the trend">
        {({ pick, sittings }) => {
          const points = sittings
            .filter((s) => s.batch_id === pick.batch_id && s.is_class && s.average_pct !== null)
            .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
          let start = points.length - 1;
          while (start > 0 && points[start].comparable_previous !== false) start -= 1;
          const run = points.slice(Math.max(0, start)).slice(-TREND_POINTS);
          if (run.length < 2) {
            return (
              <EmptyClassPanel icon={ChartLine} action={
                <Link href={cohortHref(staff, pick, "progress")} className={cn(link, tapTarget, "whitespace-nowrap")}>
                  See progress
                </Link>
              }>
                {points.length < 2
                  ? "The trend appears after the second class test."
                  : "The latest class test is not comparable with the one before."}
              </EmptyClassPanel>
            );
          }
          const names = run.map((s) => s.short_name || s.test_name);
          const label = (s: CohortSitting, i: number) =>
            names.filter((n) => n === names[i]).length > 1 ? `${names[i]} ${shortDay(s.date)}` : names[i];
          const last = run[run.length - 1];
          const prev = run[run.length - 2];
          const delta = (last.average_pct ?? 0) - (prev.average_pct ?? 0);
          const moved = Math.abs(delta) < 0.5 ? "Steady" : delta > 0 ? "Up" : "Down";
          return (
            <>
              <LineChart
                unit="%"
                yDomain={[0, 100]}
                series={[{ name: "Class average", series: 1, points: run.map((s, i) => ({ x: label(s, i), y: s.average_pct ?? 0 })) }]}
                insight={
                  <>
                    <strong className="block">Trend Insight</strong>
                    {moved === "Steady" ? "Steady" : `${moved} ${signedPts(delta).replace(/^[+−]/, "")}`} vs {prev.short_name || prev.test_name}.
                    At risk {prev.urgency_counts.at_risk} → {last.urgency_counts.at_risk}.
                  </>
                }
              />
              <Note>
                Papers differ in difficulty; compare with care ·{" "}
                <Link href={cohortHref(staff, pick, "progress")} className={cn(link, tapTarget)}>
                  Progress
                </Link>
              </Note>
            </>
          );
        }}
      </ClassGate>
    </Panel>
  );
}
