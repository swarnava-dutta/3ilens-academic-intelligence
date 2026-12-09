"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { ArrowRight, Award, ClipboardCheck, Clock3, FileBarChart, FileStack, ListFilter, Lock, Send, TriangleAlert } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useSession } from "@/components/shell/session-context";
import { DataTable, EmptyState, ErrorState, KpiBand, Panel, Select, Tag, btn, buttonClass, focusRing, type DataTableColumn } from "@/components/ui";
import { hasAnswersToConfirm, needsTeacher } from "@/components/workspace/format";
import { errorMessage, getFilters, getSubmissions } from "@/lib/api";
import { isPartialCounts } from "@/lib/attempt-scope";
import { getMyHistory, getMySubmissions } from "@/lib/student-api";
import { routes } from "@/lib/routes";
import type { DashboardFilters, Submission } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { fmtISTDate, fmtMarks, fmtPct1 } from "./format";
import { PROCESSING_LABEL, processingState, processingTone, type ProcessingState } from "./processing-state";

const PREVIEW_ROWS = 5;

function ViewAllReports({ count, expanded, onToggle, controls }: { count: number; expanded: boolean; onToggle: () => void; controls: string }) {
  if (count <= PREVIEW_ROWS) return null;
  return (
    <button type="button" aria-expanded={expanded} aria-controls={controls} onClick={onToggle} className={buttonClass("secondary", "sm")}>
      {expanded ? "Show fewer" : `View all ${count}`}
    </button>
  );
}

/** The test's name from the filters list (never the internal version code), else the file name. */
function testNames(filters: DashboardFilters | null): Map<number, string> {
  return new Map((filters?.tests ?? []).map((t) => [t.rubric_id, t.name.replace(/\s+v\d+(?:\.\d+)*$/i, "").trim()]));
}

function testOf(s: Submission, names: Map<number, string>): string {
  return names.get(s.rubric_id) || s.original_filename || `Paper ${s.id}`;
}

function ScoreCell({ s }: { s: Submission }) {
  if (s.withheld) return <span className="text-fg-muted">—</span>;
  if (s.status !== "COMPLETED" || s.total_score === null) return <span className="text-fg-muted">Not scored yet</span>;
  return (
    <span className="whitespace-nowrap tabular-nums">
      <span className="font-bold text-heading">{fmtMarks(s.total_score)}</span>
      <span className="text-fg-muted">/{fmtMarks(s.total_marks)}</span>
      {s.total_marks ? <span className="ml-1.5 text-xs text-fg-muted">{fmtPct1(s.total_score, s.total_marks)}</span> : null}
    </span>
  );
}

/**
 * The row's "Open" look. The row itself is the link (its first column's link covers the whole row),
 * so this is a visual cue only, hidden from assistive tech and never a second tab stop.
 */
const openColumn: DataTableColumn<Submission> = {
  key: "open",
  header: <span className="sr-only">Open</span>,
  label: "",
  align: "right",
  hideBelow: "sm",
  cell: () => (
    <span aria-hidden className={cn(buttonClass("secondary", "sm"), "pointer-events-none h-8 gap-1 sm:h-8")}>
      Open
      <ArrowRight className="size-3.5" strokeWidth={1.75} />
    </span>
  ),
};

/** Report ready (provisional or released), or the stage the sheet is in. */
function StatusCell({ s, student }: { s: Submission; student: boolean }) {
  if (student && s.withheld) return <Tag tone="warn">Awaiting release</Tag>;
  if (student && s.origin === "student") {
    return s.shared_with_institute ? (
      <Tag tone="neutral">Shared with your institute</Tag>
    ) : (
      <Tag tone="neutral" icon={Lock} title="Only you can see this practice report">Private</Tag>
    );
  }
  if (!student && hasAnswersToConfirm(s)) {
    return <Tag tone="warn" icon={TriangleAlert} className="whitespace-nowrap" title={`${s.low_confidence_answers} hard-to-read answers to confirm before release`}>Needs review</Tag>;
  }
  const state = processingState(s);
  if (state === "ready") {
    return s.release_status === "RELEASED" ? (
      <Tag tone="ok">Released</Tag>
    ) : (
      <Tag tone={student ? "info" : "warn"} title={student ? "Provisional until your teacher releases it" : "Not released to the student yet"}>
        {student ? "Provisional" : "Ready, not released"}
      </Tag>
    );
  }
  return <Tag tone={processingTone(state)}>{PROCESSING_LABEL[state]}</Tag>;
}

/** One status per row: the stage, with a ready report split into released and not released. */
type RowStatus = Exclude<ProcessingState, "ready"> | "released" | "unreleased" | "needs_review";

function rowStatus(s: Submission): RowStatus {
  if (hasAnswersToConfirm(s)) return "needs_review";
  const state = processingState(s);
  if (state !== "ready") return state;
  return s.release_status === "RELEASED" ? "released" : "unreleased";
}

/**
 * When every row has the same status, the status column would repeat one value: the list says it
 * once instead ("All 9 are ready, not released to students yet."). Null when the rows differ.
 */
function sameStatusLine(rows: Submission[], student: boolean): string | null {
  if (rows.length < 2 || rows.some(hasAnswersToConfirm)) return null;
  const first = rowStatus(rows[0]);
  if (rows.some((s) => rowStatus(s) !== first)) return null;
  const what =
    first === "released"
      ? "released"
      : first === "unreleased"
        ? student
          ? "provisional until your teacher releases them"
          : "ready, not released to students yet"
        : first === "needs_review"
          ? "awaiting review"
          : `at "${PROCESSING_LABEL[first]}"`;
  return `All ${rows.length} are ${what}.`;
}

/**
 * The signed-in student's reports, newest first: every paper they uploaded and every test they took,
 * with the stage each is in (Received, Validating, Needs input, Scoring, Report ready, Failed), the
 * score once marked, and whether the teacher has released it. Only the student's own rows (their
 * student key); a list with none says how to get the first one, with no made-up score.
 */
export function StudentReportList() {
  const user = useSession();
  const [expanded, setExpanded] = useState(false);
  const fetcher = useCallback(async () => {
    const [subs, filters, history] = await Promise.all([
      getMySubmissions(user), getFilters().catch(() => null), getMyHistory(user).catch(() => []),
    ]);
    const names = testNames(filters);
    for (const entry of history) {
      if (entry.rubric_id != null) names.set(entry.rubric_id, entry.rubric_name.replace(/\s+v\d+(?:\.\d+)*$/i, "").trim());
    }
    const partialIds = new Set(history.filter((entry) => entry.outcome_counts && isPartialCounts(entry.outcome_counts)).map((entry) => entry.submission_id));
    return { subs, names, partialIds };
  }, [user]);
  const { data, error, loading, reload } = useAsync(fetcher);
  const reports = data?.subs ?? [];
  const latest = reports.reduce<Submission | null>((current, s) => {
    if (s.withheld || s.status !== "COMPLETED" || s.total_score === null || !s.total_marks || s.partial_attempt || data?.partialIds.has(s.id)) return current;
    return !current || Date.parse(s.created_at) > Date.parse(current.created_at) ? s : current;
  }, null);
  const latestPaper = latest ? testOf(latest, data?.names ?? new Map()) : null;
  const released = reports.filter((s) => !s.withheld && s.release_status === "RELEASED").length;
  const inProgress = reports.filter((s) => {
    const state = processingState(s);
    return state !== "ready" && state !== "failed";
  }).length;

  const columns: DataTableColumn<Submission>[] = [
    { key: "test", header: "Paper", cell: (s) => <span className="break-words">{testOf(s, data?.names ?? new Map())}</span> },
    {
      key: "date",
      header: "Date",
      cell: (s) => fmtISTDate(s.created_at),
      sortValue: (s) => Date.parse(s.created_at),
    },
    { key: "score", header: "Observed score", align: "right", cell: (s) => <ScoreCell s={s} />, sortValue: (s) => s.total_score },
  ];
  columns.push({ key: "status", header: "Status", cell: (s) => <StatusCell s={s} student /> }, openColumn);

  return (
    <div className="min-w-0 space-y-3">
      <KpiBand
        label="My results summary"
        intro={{ title: "Executive Summary", description: "Your papers and observed results", note: "Own practice stays private" }}
        items={[
          { label: "Papers", icon: FileStack, value: data ? reports.length : "—", caption: "Tests and uploaded papers" },
          {
            label: "Observed score",
            icon: Award,
            value: latest ? fmtPct1(latest.total_score, latest.total_marks) : "—",
            caption: latest ? (
              <span title={`${fmtMarks(latest.total_score)} / ${fmtMarks(latest.total_marks)} marks · ${latestPaper}`}>
                <span className="whitespace-nowrap tabular-nums">{fmtMarks(latest.total_score)} / {fmtMarks(latest.total_marks)} marks&nbsp;·</span>{" "}
                latest complete paper
              </span>
            ) : data ? "No complete paper yet" : "Awaiting your reports",
          },
          { label: "Released reports", icon: Send, value: data ? released : "—", caption: "Available to you", captionTone: "ok" },
          { label: "In progress", icon: Clock3, value: data ? inProgress : "—", caption: "Received · validating · review · scoring" },
        ]}
      />
    <Panel
      id="student-report-records"
      icon={FileBarChart}
      title="All Results"
      description="Newest first · your own practice is private · institute reports appear when released"
      action={<ViewAllReports count={reports.length} expanded={expanded} onToggle={() => setExpanded((value) => !value)} controls="student-report-records" />}
      flush
    >
      <DataTable
        caption="My reports"
        columns={columns}
        rows={data ? (expanded ? reports : reports.slice(0, PREVIEW_ROWS)) : undefined}
        rowKey={(s) => s.id}
        rowHref={(s) => routes.student.report(s.id)}
        loading={!data && loading}
        error={
          !data && error ? (
            <ErrorState what="Could not load your reports." onRetry={() => void reload()} retrying={loading} detail={errorMessage(error)} />
          ) : undefined
        }
        empty={
          <EmptyState
            title="No reports yet."
            body="Take a test or upload a solved paper; its report shows here once it is marked."
            action={
              <>
                <Link href={routes.student.newTest} className={btn.primary}>
                  Generate a test
                </Link>
                <Link href={routes.student.upload} className={btn.secondary}>
                  Upload a solved paper
                </Link>
              </>
            }
          />
        }
      />
      {reports.length > PREVIEW_ROWS ? <p className="border-t border-border-soft px-3 py-2 text-xs text-fg-muted" aria-live="polite">Showing {expanded ? reports.length : PREVIEW_ROWS} of {reports.length} papers · newest first</p> : null}
    </Panel>
    </div>
  );
}

type StatusFilter = "all" | ProcessingState | "unreleased" | "needs_review";

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "needs_review", label: "Needs review" },
  { key: "ready", label: "Ready" },
  { key: "unreleased", label: "Ready, not released" },
  { key: "needs_input", label: "Needs input" },
  { key: "received", label: "Received" },
  { key: "validating", label: "Validating" },
  { key: "scoring", label: "Scoring" },
  { key: "failed", label: "Failed" },
];

/**
 * Every graded or in-progress sheet, newest first, with filters for batch, test and status. A row
 * opens the report in the teacher view. Counts in the status filter come from the same rows.
 */
export function InstituteReportList({ defaultBatchId }: { defaultBatchId?: number | null }) {
  const staff = useStaffRoutes();
  const [batchId, setBatchId] = useState<number | null>(defaultBatchId ?? null);
  const [rubricId, setRubricId] = useState<number | null>(null);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState(false);

  const filtersFetcher = useCallback(() => getFilters(), []);
  const filters = useAsync(filtersFetcher);
  const subsFetcher = useCallback(() => getSubmissions({ batch_id: batchId, rubric_id: rubricId }), [batchId, rubricId]);
  const { data, error, loading, reload } = useAsync(subsFetcher);
  const names = useMemo(() => testNames(filters.data), [filters.data]);

  const counts = useMemo(() => {
    const c = new Map<StatusFilter, number>();
    for (const s of data ?? []) {
      const st = hasAnswersToConfirm(s) ? "needs_review" : processingState(s);
      c.set(st, (c.get(st) ?? 0) + 1);
      if (st === "ready" && s.release_status !== "RELEASED" && !hasAnswersToConfirm(s)) c.set("unreleased", (c.get("unreleased") ?? 0) + 1);
    }
    c.set("all", data?.length ?? 0);
    return c;
  }, [data]);

  const rows = useMemo(
    () =>
      (data ?? []).filter((s) => {
        if (status === "all") return true;
        if (status === "needs_review") return hasAnswersToConfirm(s);
        const st = processingState(s);
        if (status === "unreleased") return st === "ready" && s.release_status !== "RELEASED" && !hasAnswersToConfirm(s);
        if (status === "ready") return st === "ready" && !hasAnswersToConfirm(s);
        return st === status;
      }),
    [data, status],
  );

  const tests = (filters.data?.tests ?? []).filter((t) => batchId === null || t.batch_ids.includes(batchId));

  const columns: DataTableColumn<Submission>[] = [
    {
      key: "student",
      header: "Student",
      // Below 768 px the Test column is hidden, so the test goes under the name: rows stay distinct.
      cell: (s) => (
        <>
          {s.student_name || "Unnamed student"}
          <span className="block text-dense font-normal text-fg-muted md:hidden">{testOf(s, names)}</span>
        </>
      ),
      sortValue: (s) => s.student_name,
    },
    { key: "test", header: "Paper", cell: (s) => <span className="break-words">{testOf(s, names)}</span>, hideBelow: "md" },
    {
      key: "date",
      header: "Uploaded",
      cell: (s) => fmtISTDate(s.created_at),
      sortValue: (s) => Date.parse(s.created_at),
      hideBelow: "lg",
    },
    { key: "score", header: "Observed score", align: "right", cell: (s) => <ScoreCell s={s} />, sortValue: (s) => s.total_score },
  ];
  const same = sameStatusLine(rows, false);
  if (!same) columns.push({ key: "status", header: "Status", cell: (s) => <StatusCell s={s} student={false} /> });
  columns.push(openColumn);

  const shown = STATUS_FILTERS.filter((f) => f.key === "all" || f.key === status || (counts.get(f.key) ?? 0) > 0);
  /** The status filters only help when the sheets differ in status (or one is already chosen). */
  const kinds = new Set((data ?? []).map(rowStatus)).size;
  const showFilters = status !== "all" || kinds > 1;

  return (
    <div className="min-w-0 space-y-3">
      <KpiBand
        label="Review & release summary"
        intro={{ title: "Release summary", description: "Grade · Check · Release" }}
        items={[
          { label: "Answer sheets", icon: FileStack, value: data ? data.length : "—", caption: "Uploaded sheets" },
          { label: "Needs review", icon: ClipboardCheck, value: data ? data.filter(needsTeacher).length : "—", caption: "Answers to confirm", captionTone: "warn", href: `${staff.intake()}#queue-review` },
          {
            label: "Released",
            icon: Send,
            value: data ? (counts.get("ready") ?? 0) - (counts.get("unreleased") ?? 0) : "—",
            unit: data ? `/${data.length}` : undefined,
            caption: "Available to students",
            captionTone: "ok",
          },
          { label: "Ready, not released", icon: Clock3, value: data ? counts.get("unreleased") ?? 0 : "—", caption: "Pending release", captionTone: "warn" },
        ]}
      />
      <Panel icon={ListFilter} title="Report Filters" description="Batch · paper · processing status">
      <div role="search" aria-label="Filter the reports" className="min-w-0">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5">
          <div className="flex min-w-0 flex-[1_1_10rem] flex-col gap-1 sm:max-w-60">
            <label htmlFor="reports-batch" className="text-xs font-bold text-heading">
              Batch
            </label>
            <Select
              id="reports-batch"
              value={batchId ?? ""}
              onChange={(e) => {
                setBatchId(e.target.value ? Number(e.target.value) : null);
                setRubricId(null);
              }}
              className="w-full"
            >
              <option value="">All batches</option>
              {(filters.data?.batches ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex min-w-0 flex-[2_1_14rem] flex-col gap-1 sm:max-w-md">
            <label htmlFor="reports-test" className="text-xs font-bold text-heading">
              Paper
            </label>
            <Select
              id="reports-test"
              value={rubricId ?? ""}
              onChange={(e) => setRubricId(e.target.value ? Number(e.target.value) : null)}
              className="w-full"
            >
              <option value="">All papers</option>
              {tests.map((t) => (
                <option key={t.rubric_id} value={t.rubric_id}>
                  {names.get(t.rubric_id) ?? t.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {showFilters ? (
          <div role="group" aria-label="Status" className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-2.5">
            <span aria-hidden className="text-xs font-bold text-heading">Status</span>
            {shown.map((f) => {
              const active = status === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatus(f.key)}
                  className={cn(
                    "inline-flex min-h-11 min-w-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control border px-3 text-dense font-semibold transition-colors duration-150 ease-out sm:min-h-8",
                    focusRing,
                    active
                      ? "border-transparent bg-tab-active text-white shadow-[inset_0_-3px_0_var(--color-tab-underline)]"
                      : "border-tab-border bg-tab text-heading hover:border-kpi-icon/50",
                  )}
                >
                  {f.label} <span className={cn("tabular-nums", active ? "text-white" : "text-fg-muted")}>{counts.get(f.key) ?? 0}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      </Panel>

      <Panel
        id="institute-report-records"
        icon={FileStack}
        title="Answer Sheets"
        description={<>
          Newest first · open a row to review and release
          {same ? <span className="mt-0.5 block">{same}</span> : null}
        </>}
        action={<ViewAllReports count={rows.length} expanded={expanded} onToggle={() => setExpanded((value) => !value)} controls="institute-report-records" />}
        flush
      >
        <DataTable
          caption="Answer sheets"
          columns={columns}
          rows={expanded ? rows : rows.slice(0, PREVIEW_ROWS)}
          rowKey={(s) => s.id}
          rowHref={(s) => staff.report(s.id)}
          loading={!data && loading}
          error={
            !data && error ? (
              <ErrorState what="Could not load the reports." onRetry={() => void reload()} retrying={loading} detail={errorMessage(error)} />
            ) : undefined
          }
          empty={
            <EmptyState
              title={data?.length ? "No report matches these filters." : "No sheets graded yet."}
              body={data?.length ? "Choose All to see every report." : "Grade answer sheets on Intake & review; each one is listed here."}
              action={
                data?.length ? undefined : (
                  <Link href={staff.intake()} className={btn.primary}>
                    Go to Intake & review
                  </Link>
                )
              }
            />
          }
        />
        {rows.length > PREVIEW_ROWS ? <p className="border-t border-border-soft px-3 py-2 text-xs text-fg-muted" aria-live="polite">Showing {expanded ? rows.length : PREVIEW_ROWS} of {rows.length} answer sheets</p> : null}
      </Panel>
    </div>
  );
}
