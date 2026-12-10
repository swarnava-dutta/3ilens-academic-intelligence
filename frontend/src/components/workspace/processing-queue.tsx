"use client";

import { useOptionalSession } from "@/components/shell/session-context";
import { ReleaseDialog, type ReleaseTarget } from "@/components/cohort/release-dialog";
import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CircleCheck, CircleX, ClipboardCheck, Files, LoaderCircle, RefreshCw } from "lucide-react";
import { FilterBar, useDashboardFilters } from "@/components/shared/filter-bar";
import { btn, EmptyState, ErrorState, iconBtn, Notice, Panel, PanelSkeleton, Skeleton, Tab, TabList, TabPanel, Tabs, th } from "@/components/ui";
import { errorCode, errorMessage, getFilters, retrySubmission } from "@/lib/api";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { countByFilter, FILTER_LABEL, hasAnswersToConfirm, isReadyToRelease, matchesFilter, needsTeacher, SHEET_STATE_LABEL, sheetCount, sheetStage, type QueueFilter } from "./format";
import { IntakeBanner } from "./intake-banner";
import { DESKTOP_ONLY, NUMERIC_COLUMNS, QUEUE_COLUMNS, QueueRow, retryErrorText, WIDE_ONLY, XL_ONLY, type RowAction } from "./queue-row";
import { hasDashboardFilters, queueBusy, useSubmissions, type SubmissionsQueue } from "./use-submissions";

type QueueTab = QueueFilter | "RELEASED";
const FILTERS: { value: QueueTab; label: string }[] = [
  ...(["ALL", "PROCESSING", "HUMAN_REVIEW_REQUIRED", "COMPLETED"] as const)
    .map((value) => ({ value, label: FILTER_LABEL[value] })),
  { value: "RELEASED", label: "Released" },
  { value: "FAILED", label: FILTER_LABEL.FAILED },
];

/** Legacy queue links pick a status and scroll to the single list. */
const HASH_FILTERS: Record<string, QueueTab> = {
  "#queue-processing": "PROCESSING",
  "#queue-completed": "COMPLETED",
  "#queue-released": "RELEASED",
  "#queue-review": "HUMAN_REVIEW_REQUIRED",
  "#queue-review-all": "HUMAN_REVIEW_REQUIRED",
  "#queue-failed": "FAILED",
};

const QUEUE_ID = "queue";
const PREVIEW_ROWS = 5;
const FILTER_ICONS = { ALL: Files, PROCESSING: LoaderCircle, HUMAN_REVIEW_REQUIRED: ClipboardCheck, COMPLETED: CircleCheck, RELEASED: CircleCheck, FAILED: CircleX };

interface ProcessingQueueProps {
  /** Unfiltered queue polled by the workspace (reused when no dashboard filter is set). */
  queue: SubmissionsQueue;
  /** Intake batch to show the progress banner for (null = none). */
  intakeBatchId: string | null;
  onDismissIntake: () => void;
  batchTargetSeconds?: number;
}

function columnClass(c: string, i: number): string {
  return cn(
    th,
    NUMERIC_COLUMNS.has(c) && "text-right",
    DESKTOP_ONLY.has(c) &&
      (WIDE_ONLY.has(c) ? "hidden 2xl:table-cell" : XL_ONLY.has(c) ? "hidden xl:table-cell" : "hidden md:table-cell"),
    i === 0 && "w-full pl-4 md:w-auto",
    (c === "Score" || c === QUEUE_COLUMNS.at(-1)) && "w-px",
    c === QUEUE_COLUMNS.at(-1) && "pr-4 text-right",
  );
}

/**
 * The single uploaded-sheet list: status tabs, batch / test / urgency filters and the table.
 * Uses useSearchParams, so it must render inside <Suspense>.
 */
export function ProcessingQueue({ queue, intakeBatchId, onDismissIntake, batchTargetSeconds }: ProcessingQueueProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const faculty = useOptionalSession()?.role === "faculty";
  const query = useDashboardFilters();
  const filtered = hasDashboardFilters(query);
  // A filtered view polls fast while any sheet is processing, so a new upload shows up as before.
  const own = useSubmissions(query, filtered, queueBusy(queue.submissions));
  const view = filtered ? own : queue;
  const { submissions, error, fetchedAt } = view;

  const requested = searchParams.get("status")?.toUpperCase();
  const filter: QueueTab = FILTERS.find((item) => item.value === requested)?.value
    ?? (submissions?.some(needsTeacher) ? "HUMAN_REVIEW_REQUIRED" : "ALL");
  const [expandedFilter, setExpandedFilter] = useState<QueueTab | null>(null);
  const [releaseRows, setReleaseRows] = useState<ReleaseTarget[] | null>(null);
  const [releaseNotice, setReleaseNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [actions, setActions] = useState<Record<number, RowAction>>({});
  // rubric_id -> paper name (the Paper filter's names); refetched when a sheet with a new paper appears.
  const [papers, setPapers] = useState<Map<number, string>>(new Map());
  const paperIds = [...new Set(queue.submissions?.map((s) => s.rubric_id))].sort().join();

  const setFilter = useCallback((next: QueueTab) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("status", next);
    router.replace(`${pathname}?${params}#queue`, { scroll: false });
  }, [pathname, router, searchParams]);

  // Legacy queue hashes choose the status on click and on load.
  useEffect(() => {
    function show(hash: string): boolean {
      const next = HASH_FILTERS[hash];
      if (!next) return false;
      setFilter(next);
      if (hash === "#queue-review-all") setExpandedFilter(next);
      document.getElementById(QUEUE_ID)?.scrollIntoView({ block: "start" });
      window.setTimeout(() => {
        const selected = document
          .getElementById(QUEUE_ID)
          ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
        selected?.focus({ preventScroll: true });
        selected?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }, 0);
      return true;
    }
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const href = (e.target as Element | null)?.closest?.("a[href]")?.getAttribute("href") ?? "";
      if (show(href)) e.preventDefault();
    }
    const fromHash = () => void show(window.location.hash);
    const timer = window.setTimeout(fromHash, 0);
    document.addEventListener("click", onClick);
    window.addEventListener("hashchange", fromHash);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", onClick);
      window.removeEventListener("hashchange", fromHash);
    };
  }, [setFilter]);

  useEffect(() => {
    if (!paperIds) return;
    let cancelled = false;
    getFilters()
      .then((f) => {
        if (!cancelled) setPapers(new Map(f.tests.map((t) => [t.rubric_id, t.name.replace(/\s+v\d+(?:\.\d+)*$/i, "").trim()])));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [paperIds]);

  const counts = submissions ? { ...countByFilter(submissions), RELEASED: submissions.filter((s) => s.status === "COMPLETED" && s.release_status === "RELEASED").length } : null;
  const visible = submissions?.filter((s) =>
    filter === "HUMAN_REVIEW_REQUIRED" ? needsTeacher(s)
      : filter === "COMPLETED" ? isReadyToRelease(s)
        : filter === "RELEASED" ? s.status === "COMPLETED" && s.release_status === "RELEASED"
        : matchesFilter(s.status, filter),
  ) ?? [];
  const reconnecting = error !== null && submissions !== null;
  // Uniform stages get a short summary; each row retains its colour-coded status.
  const states = new Set(visible.map((s) => needsTeacher(s) ? "needs_input" : sheetStage(s).state));
  const toConfirm = visible.filter(hasAnswersToConfirm).length;
  const graded = visible.filter((s) => s.status === "COMPLETED").length;
  const [onlyState] = states;
  const sameState =
    !toConfirm && visible.length > 1 && states.size === 1 && onlyState !== "received" && onlyState !== "validating" && onlyState !== "scoring"
      ? onlyState
      : null;
  const showStatus = true;

  async function refreshAll() {
    await Promise.all([queue.refresh(), filtered ? own.refresh() : Promise.resolve()]);
  }

  async function manualRefresh() {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  }

  async function retry(s: Submission) {
    setActions((prev) => ({ ...prev, [s.id]: { busy: true, error: null } }));
    try {
      const updated = await retrySubmission(s.id);
      queue.addOptimistic(updated);
      setActions((prev) => ({ ...prev, [s.id]: { busy: false, error: null } }));
      await refreshAll();
    } catch (err) {
      setActions((prev) => ({
        ...prev,
        [s.id]: { busy: false, error: retryErrorText(errorCode(err), errorMessage(err)) },
      }));
    }
  }

  return (
    <Panel
      id={QUEUE_ID}
      titleId="queue-title"
      title="Processing and review queue"
      icon={Files}
      // Phones: refresh stays beside the title instead of taking its own row.
      className="max-sm:[&>div:first-child]:flex-nowrap max-sm:[&>div:first-child>div:last-child]:basis-auto max-sm:[&>div:first-child>div:last-child]:pt-0"
      action={
        <button
          type="button"
          onClick={manualRefresh}
          disabled={refreshing}
          className={cn(iconBtn, "max-[700px]:size-11!")}
          aria-label="Refresh the list now"
          title="Refresh the list now"
        >
          <RefreshCw className={cn("size-4 shrink-0", refreshing && "motion-safe:animate-spin")} strokeWidth={1.75} aria-hidden />
        </button>
      }
      description={
        <span aria-live="polite">
          {reconnecting ? (
            <span className="font-medium text-warning">Reconnecting. The list shows the last known status.</span>
          ) : toConfirm ? (
            <>
              <span className="whitespace-nowrap tabular-nums">{graded} graded</span>{" · "}
              <span className="whitespace-nowrap tabular-nums">{toConfirm} need your check</span>{" "}
              before release. Check answers from each report.
            </>
          ) : sameState ? (
            `${filter === "ALL" ? `All ${sheetCount(visible.length)}` : `These ${sheetCount(visible.length)}`}: ${filter === "RELEASED" ? "released" : sameState === "needs_input" ? "need your check" : SHEET_STATE_LABEL[sameState].toLowerCase()}.`
          ) : (
            "Check answers, then release ready reports to students."
          )}
        </span>
      }
      flush
    >
      {intakeBatchId ? (
        <div className="px-4 pb-3">
          <IntakeBanner
            intakeBatchId={intakeBatchId}
            submissions={queue.submissions}
            now={queue.fetchedAt}
            targetSeconds={batchTargetSeconds}
            onDismiss={onDismissIntake}
          />
        </div>
      ) : null}

      <Tabs value={filter} onValueChange={(v) => setFilter(v as QueueTab)}>
        <div className="px-3 pb-3">
          <TabList label="Show sheets by status" className="min-w-0">
            {FILTERS.map(({ value, label }) => {
              const count = counts?.[value];
              return (
                <Tab key={value} value={value} icon={FILTER_ICONS[value]}>
                  <span className="inline-flex max-w-full flex-nowrap items-center justify-center gap-1 whitespace-nowrap">
                    {label}
                    <span className={cn("inline-flex shrink-0 items-center rounded-tag px-1.5 py-0.5 text-xs font-medium tabular-nums", filter === value ? "bg-secondary-foreground/15 text-secondary-foreground" : "bg-border-soft text-fg-muted")}>
                      {count ?? "–"}
                    </span>
                  </span>
                </Tab>
              );
            })}
          </TabList>
        </div>

        {/* Batch / test / urgency (URL params; hidden while /api/filters is unavailable) */}
        <div className="border-b border-border-soft px-4 py-3 empty:hidden">
          <FilterBar show={["batch", "test", "urgency"]} />
          {filtered ? (
            <p className="mt-2 text-xs text-fg-muted">
              Filtered view{query.urgency ? "; urgency applies to graded sheets only" : ""}. Clear the filters to see
              every sheet.
            </p>
          ) : null}
        </div>

        <TabPanel value={filter} className="pt-0">
          {releaseNotice ? <Notice tone="ok" className="mx-4 mb-3">{releaseNotice}</Notice> : null}
          {filter === "COMPLETED" && visible.length > 0 ? <div className="px-4 pb-3">
            {faculty ? <button type="button" className={btn.primary} disabled={refreshing || reconnecting} onClick={() => {
              setReleaseNotice(null);
              setReleaseRows(visible.map((s) => ({ submission_id: s.id, student_name: s.student_name,
                pct: s.percentage ?? (s.total_score !== null && s.total_marks > 0 ? s.total_score / s.total_marks * 100 : 0) })));
            }}>Release {visible.length} ready reports</button> : <p className="text-sm text-fg-muted">Awaiting faculty release</p>}
          </div> : null}
          {submissions === null ? (
            error ? (
              <div className="p-4">
                <ErrorState
                  what="Could not load the uploaded sheets."
                  onRetry={manualRefresh}
                  retrying={refreshing}
                  detail={error}
                />
              </div>
            ) : (
              <QueueSkeleton />
            )
          ) : submissions.length === 0 && !filtered ? (
            <div className="p-4">
              <EmptyState
                title="No answer sheets uploaded yet."
                body="Add the answer key and the first answer sheet above. The key is drafted from the paper and each sheet is graded against it straight away."
                action={
                  <a href="#upload" className={btn.secondary}>
                    Go to the upload panel
                  </a>
                }
              />
            </div>
          ) : visible.length === 0 ? (
            <div className="p-4">
              <EmptyState
                title={filtered ? "No sheets match these filters." : "No sheets with this status."}
                action={
                  filter !== "ALL" ? (
                    <button type="button" onClick={() => setFilter("ALL")} className={btn.secondary}>
                      Show all sheets
                    </button>
                  ) : null
                }
              />
            </div>
          ) : (
            <div className="min-w-0">
            <div className="relative max-w-full overflow-x-auto rounded-b-panel">
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">Answer sheets with their paper and file, processing status, score and review actions.</caption>
                <thead>
                  <tr>
                    {QUEUE_COLUMNS.filter((c) => showStatus || c !== "Status").map((c, i) => (
                      <th key={c} scope="col" className={columnClass(c, i)}>
                        {c === QUEUE_COLUMNS.at(-1) ? <span className="sr-only">{c}</span> : c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(expandedFilter === filter ? visible : visible.slice(0, PREVIEW_ROWS)).map((s) => (
                    <QueueRow
                      key={s.id}
                      submission={s}
                      paper={papers.get(s.rubric_id) ?? null}
                      now={fetchedAt}
                      action={actions[s.id]}
                      onRetry={(row) => void retry(row)}
                      onChanged={() => void refreshAll()}
                      showStatus={showStatus}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {visible.length > PREVIEW_ROWS ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-soft px-4 py-3 text-xs text-fg-muted">
                <span>{expandedFilter === filter ? `All ${visible.length} sheets` : `Showing ${PREVIEW_ROWS} of ${visible.length} sheets`}</span>
                <button type="button" className={btn.secondary} onClick={() => setExpandedFilter(expandedFilter === filter ? null : filter)} aria-expanded={expandedFilter === filter}>
                  {expandedFilter === filter ? "Show fewer" : "View all"}
                </button>
              </div>
            ) : null}
            </div>
          )}
        </TabPanel>
      </Tabs>
      <ReleaseDialog rows={releaseRows} isDemo={submissions?.filter((s) => releaseRows?.some((row) => row.submission_id === s.id)).every((s) => s.is_demo) ?? false}
        onClose={() => setReleaseRows(null)} onReleased={(count) => {
          setReleaseNotice(`Released ${Math.abs(count)} ${Math.abs(count) === 1 ? "report" : "reports"}.`);
          if (count > 0) setReleaseRows(null);
          void refreshAll();
        }} />
    </Panel>
  );
}

/* ------------------------------------------------------------------ */

/** Panel-shaped placeholder (also the Suspense fallback while URL filters are read). */
export function QueueSkeletonCard() {
  return <PanelSkeleton rows={4} label="Loading the processing and review queue" />;
}

function QueueSkeleton() {
  return (
    <div className="space-y-3 p-4" aria-busy="true">
      <span role="status" className="sr-only">
        Loading the processing and review queue
      </span>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="hidden h-4 w-20 sm:block" />
        </div>
      ))}
    </div>
  );
}
