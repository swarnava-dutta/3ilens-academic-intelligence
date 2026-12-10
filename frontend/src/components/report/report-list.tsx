"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { ArrowRight, FileBarChart, Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useNewReportsSince } from "@/components/shell/report-alerts";
import { useSession } from "@/components/shell/session-context";
import { DataTable, EmptyState, ErrorState, Panel, Segmented, Tag, btn, buttonClass, type DataTableColumn } from "@/components/ui";
import { awaitingRelease, LABELS, paperNames, testName } from "@/components/student/format";
import { errorMessage, getFilters } from "@/lib/api";
import { plural } from "@/lib/format";
import { getMyHistory, getMySubmissions, seenReports } from "@/lib/student-api";
import { routes } from "@/lib/routes";
import type { Submission } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { fmtISTDate, fmtMarks, fmtPct1 } from "./format";
import { PROCESSING_LABEL, processingState, processingTone } from "./processing-state";

const PAGE_ROWS = 20;

// Sheets awaiting release are filtered on Intake & review; here they only carry their status.
type Show = "all" | "teacher" | "practice";

const SHOW_OPTIONS: readonly { value: Show; label: string }[] = [
  { value: "all", label: "All" },
  { value: "teacher", label: "From your teacher" },
  { value: "practice", label: "My practice" },
];

const SHOWS: Record<Show, (s: Submission) => boolean> = {
  all: () => true,
  teacher: (s) => s.origin !== "student",
  practice: (s) => s.origin === "student",
};

/** The paper's name (the same as Assessments and Intake & review), else the file name. */
function testOf(s: Submission, names: Map<number, string>): string {
  return names.get(s.rubric_id) || testName(s.original_filename || `Paper ${s.id}`);
}

function ScoreCell({ s }: { s: Submission }) {
  if (awaitingRelease(s)) return <span className="text-fg-muted">—</span>;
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

/** Released, awaiting the teacher, the student's own practice (private or shared), or the stage the sheet is in. */
function StatusCell({ s }: { s: Submission }) {
  if (awaitingRelease(s)) return <Tag tone="info">Awaiting teacher release</Tag>;
  if (s.origin === "student" && processingState(s) === "ready") {
    return s.shared_with_institute ? (
      <Tag tone="neutral">Shared with your institute</Tag>
    ) : (
      <Tag tone="neutral" icon={Lock} title="Only you can see this practice report">Private</Tag>
    );
  }
  const state = processingState(s);
  if (state === "ready") return <Tag tone="ok">Released</Tag>;
  return <Tag tone={processingTone(state)}>{PROCESSING_LABEL[state]}</Tag>;
}

/**
 * The signed-in student's reports, newest first: every paper they uploaded and every test they took,
 * with the stage each is in, the score once marked, and whether the teacher has released it. One
 * summary line, filter chips (All, From your teacher, My practice) and 20 rows at a
 * time. Only the student's own rows (their student key); a list with none says how to get the first one.
 */
export function StudentReportList() {
  const user = useSession();
  const [show, setShow] = useState<Show>("all");
  const [limit, setLimit] = useState(PAGE_ROWS);
  // Released reports that arrived since the last visit and are still unopened: the ones the badge counted.
  const since = useNewReportsSince();
  const seen = since && user.studentKey ? seenReports(user.studentKey) : null;
  const isNew = (s: Submission) =>
    Boolean(since && seen && s.status === "COMPLETED" && !s.withheld && s.updated_at > since && !seen.has(s.id));
  const fetcher = useCallback(async () => {
    const [subs, filters, history] = await Promise.all([
      getMySubmissions(user), getFilters().catch(() => null), getMyHistory(user).catch(() => []),
    ]);
    return { subs, names: paperNames(filters?.tests ?? [], history) };
  }, [user]);
  const { data, error, loading, reload } = useAsync(fetcher);
  const reports = data?.subs ?? [];
  const awaiting = reports.filter(awaitingRelease).length;
  const rows = reports.filter(SHOWS[show]);

  const columns: DataTableColumn<Submission>[] = [
    { key: "test", header: "Paper", cell: (s) => <span className="break-words">{testOf(s, data?.names ?? new Map())}</span> },
    {
      key: "date",
      header: "Date",
      cell: (s) => fmtISTDate(s.created_at),
      sortValue: (s) => Date.parse(s.created_at),
    },
    { key: "score", header: LABELS.score, align: "right", cell: (s) => <ScoreCell s={s} />, sortValue: (s) => s.total_score },
    {
      key: "status",
      header: "Status",
      cell: (s) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusCell s={s} />
          {isNew(s) ? <Tag tone="info">New</Tag> : null}
        </span>
      ),
    },
    openColumn,
  ];

  return (
    <Panel
      id="student-report-records"
      icon={FileBarChart}
      title="All results"
      description={
        data
          ? [plural(reports.length, "result"), awaiting ? `${awaiting} awaiting your teacher` : null, "newest first"].filter(Boolean).join(" · ")
          : undefined
      }
      action={
        reports.length ? (
          <Segmented
            label="Show results"
            value={show}
            onChange={(next) => {
              setShow(next);
              setLimit(PAGE_ROWS);
            }}
            options={SHOW_OPTIONS}
            className="flex-wrap"
          />
        ) : null
      }
      flush
    >
      <DataTable
        caption="My results"
        columns={columns}
        rows={data ? rows.slice(0, limit) : undefined}
        rowKey={(s) => s.id}
        rowHref={(s) => routes.student.report(s.id)}
        loading={!data && loading}
        error={
          !data && error ? (
            <ErrorState what="Could not load your results." onRetry={() => void reload()} retrying={loading} detail={errorMessage(error)} />
          ) : undefined
        }
        empty={
          reports.length ? (
            <EmptyState title="No results in this view." body="Choose All to see every result." />
          ) : (
            <EmptyState
              title="No results yet."
              body="Take a test or upload a solved paper; its result shows here once it is marked."
              action={
                <>
                  <Link href={routes.student.newTest} className={btn.primary}>
                    {LABELS.newTest}
                  </Link>
                  <Link href={`${routes.student.upload}#upload`} className={btn.secondary}>
                    {LABELS.upload}
                  </Link>
                </>
              }
            />
          )
        }
      />
      {rows.length > PAGE_ROWS ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-soft px-3 py-2">
          <p className="text-xs text-fg-muted" aria-live="polite">
            Showing {Math.min(limit, rows.length)} of {rows.length}
          </p>
          {limit < rows.length ? (
            <button type="button" onClick={() => setLimit((n) => n + PAGE_ROWS)} className={buttonClass("secondary", "sm")}>
              Show {Math.min(PAGE_ROWS, rows.length - limit)} more
            </button>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

/** Older staff list links lead to the single intake queue, retaining their filters. */
export function InstituteReportList({ defaultBatchId }: { defaultBatchId?: number | null }) {
  const staff = useStaffRoutes();
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = new URLSearchParams(searchParams.toString());
  if (defaultBatchId && !params.has("batch_id")) params.set("batch_id", String(defaultBatchId));
  if (!params.has("batch_id") && params.has("batch")) params.set("batch_id", params.get("batch")!);
  if (!params.has("rubric_id") && params.has("paper")) params.set("rubric_id", params.get("paper")!);
  const legacyStatus: Record<string, string> = {
    all: "ALL", needs_review: "HUMAN_REVIEW_REQUIRED", unreleased: "COMPLETED", ready: "COMPLETED",
    released: "RELEASED", received: "PROCESSING", validating: "PROCESSING", scoring: "PROCESSING", failed: "FAILED",
  };
  const status = params.get("status")?.toLowerCase();
  if (status && legacyStatus[status]) params.set("status", legacyStatus[status]);
  const query = params.toString();
  const href = `${staff.intake()}${query ? `?${query}` : ""}#queue`;
  useEffect(() => { router.replace(href); }, [href, router]);
  return <p role="status" className="text-sm text-fg-muted">Opening the processing and review queue… <Link href={href} className={btn.link}>Open Intake &amp; review</Link></p>;
}
