"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { Download, LoaderCircle, RefreshCw, SlidersHorizontal, Target, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHealth } from "@/components/app-shell";
import { FilterBar, useDashboardFilters } from "@/components/shared/filter-bar";
import { Popover } from "@/components/shared/popover";
import { URGENCY_LABELS } from "@/components/shared/urgency-badge";
import { useSession } from "@/components/shell/session-context";
import { Dialog } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { btn, focusRing, panel } from "@/components/ui/styles";
import { Tab, TabList, TabPanel, Tabs } from "@/components/ui/tabs";
import { Toast, type ToastMessage } from "@/components/ui/toast";
import { bundleZipUrl, errorMessage, errorStatus, getStudentRoster } from "@/lib/api";
import { plural } from "@/lib/format";
import type { RosterRow, StudentRoster } from "@/lib/types";
import { cn } from "@/lib/utils";
import { demoTagFor } from "./bits";
import { downloadCsv } from "./export-csv";
import { ExportList, ExportMenu, useExportScope, type ExportItems } from "./export-menu";
import { isoDay, studentParam, versionedNames } from "./format";
import { LogActionDialog, type LogTarget } from "./log-action-dialog";
import { normalizeRoster } from "./normalize-roster";
import {
  describeNarrowing,
  filterRows,
  isNarrowed,
  readRosterParams,
  readTab,
  SORT_LABELS,
  segmentCounts,
  sortRows,
} from "./roster-logic";
import { RosterTable, type RosterDetail } from "./roster-table";
import { RosterToolbar, type ParamUpdate } from "./roster-toolbar";
import { StudentDrawer } from "./student-drawer";
import { StudentsSkeletonBody } from "./students-skeleton";
import { TopicsView } from "./topics-view";

/** Rows shown before "View all" (a short first screen; the panel description carries the totals). */
const PAGE = 5;

type Loaded = { key: string; roster: StudentRoster } | { key: string; error: string; status: number | null };

/** /students: one row per student, and the chapters to re-teach, for owner and faculty alike. Reads its
 * state from the URL, so the page renders it inside <Suspense>. */
export function StudentsView() {
  const staff = useStaffRoutes();
  const user = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = useDashboardFilters();
  const query = searchParams.toString();
  const params = useMemo(() => readRosterParams(new URLSearchParams(query)), [query]);
  const tab = readTab(searchParams.get("tab"));
  const demoExcluded = searchParams.get("demo") === "exclude";
  const selected = searchParams.get("student");

  const batchId = filters.batch_id ?? null;
  const rubricId = filters.rubric_id ?? null;
  const branch = Number(searchParams.get("branch_id"));
  const branchId = Number.isInteger(branch) && branch > 0 ? branch : null;
  const [nonce, setNonce] = useState(0);
  const key = `${batchId}|${rubricId}|${branchId}|${demoExcluded}#${nonce}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [roster, setRoster] = useState<StudentRoster | null>(null);
  const [logTarget, setLogTarget] = useState<LogTarget | null>(null);
  const [actionsRefresh, setActionsRefresh] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [scopeSheet, setScopeSheet] = useState(false);
  const closeToast = useCallback(() => setToast(null), []);
  const opener = useRef<HTMLElement | null>(null);
  // "Show all" belongs to one filter state: any filter / sort / scope change starts short again
  // (opening a student's drawer does not).
  const listKey = useMemo(() => {
    const q = new URLSearchParams(query);
    q.delete("student");
    q.delete("tab");
    return q.toString();
  }, [query]);
  const [showAllFor, setShowAllFor] = useState<string | null>(null);
  const showAll = showAllFor === listKey;

  // Faculty open on their own batch, as on their Dashboard.
  useEffect(() => {
    if (user.role !== "faculty" || user.batchId == null || searchParams.has("batch_id")) return;
    const next = new URLSearchParams(searchParams.toString());
    next.set("batch_id", String(user.batchId));
    router.replace(`${pathname}?${next}`, { scroll: false });
  }, [user.role, user.batchId, searchParams, router, pathname]);

  useEffect(() => {
    let cancelled = false;
    const scopeQuery = { batch_id: batchId, rubric_id: rubricId, branch_id: branchId, demo: demoExcluded ? false : null };
    getStudentRoster(scopeQuery)
      .then((raw) => {
        if (cancelled) return;
        const data = normalizeRoster(raw);
        setRoster(data);
        setLoaded({ key, roster: data });
      })
      .catch((err) => {
        if (!cancelled) setLoaded({ key, error: errorMessage(err), status: errorStatus(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [key, batchId, rubricId, branchId, demoExcluded]);

  const setParams = useCallback(
    (update: ParamUpdate) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [name, value] of Object.entries(update)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams],
  );

  const loading = loaded?.key !== key;
  const failure = !loading && loaded && "error" in loaded ? loaded : null;
  const rows = useMemo(() => roster?.rows ?? [], [roster]);
  const visible = useMemo(() => sortRows(filterRows(rows, params), params.sort, params.view), [rows, params]);
  const versioned = useMemo(() => versionedNames(rows), [rows]);
  const counts = useMemo(() => segmentCounts(rows, params), [rows, params]);
  const summary = roster?.summary ?? null;
  const mixed = !!summary && summary.demo_students > 0 && summary.real_students > 0;
  const demoTag = summary ? demoTagFor(summary.demo_students, summary.real_students) : null;
  const selectedRow = selected ? (rows.find((r) => studentParam(r) === selected) ?? null) : null;
  const narrowed = isNarrowed(params);

  const openStudent = (row: RosterRow, from: HTMLElement) => {
    opener.current = from;
    setParams({ student: studentParam(row) });
  };
  const closeStudent = () => {
    setParams({ student: null });
    const back = opener.current;
    if (back) requestAnimationFrame(() => back.isConnected && back.focus());
  };
  const clearNarrowing = () => setParams({ urgency: null, topic: null, view: null, q: null, release: null });

  const detail: RosterDetail =
    params.view === "technique" || params.sort === "marks_lost"
      ? "technique"
      : params.view === "waiting"
        ? "waiting"
        : params.release
          ? "release"
          : null;

  const onRecorded = (count: number) => {
    const name = logTarget?.row.student_name;
    setNonce((n) => n + 1);
    setActionsRefresh((n) => n + 1);
    setToast({ kind: count > 0 ? "success" : "error", message: count > 0 ? `Intervention logged${name ? ` for ${name}` : ""}.` : "Intervention partly saved. Retry the remaining actions in the dialog." });
  };

  const exportCsv = () => {
    const scope = [batchId ? `batch${batchId}` : "all-batches", rubricId ? `test${rubricId}` : null].filter(Boolean).join("_");
    downloadCsv(visible, `3iLens_students_${scope}_${isoDay(new Date().toISOString()).replace(/-/g, "")}.csv`);
  };

  const pageRows = showAll ? visible : visible.slice(0, PAGE);
  const { batches } = useHealth();
  const exportScope = useExportScope(
    batchId === null ? null : (batches?.find((b) => b.id === batchId)?.name ?? rows[0]?.batch.name ?? `Batch ${batchId}`),
    rubricId === null ? "latest papers" : (rows.find((r) => r.latest)?.latest?.short_name ?? "the chosen paper"),
    branchId,
  );
  const zipUrl = bundleZipUrl({ batch_id: batchId, rubric_id: rubricId, branch_id: branchId });
  const exportItems: ExportItems = {
    csv: visible.length === 0 ? "No students match these filters" : {
      onClick: exportCsv,
      note: `${plural(visible.length, "student")} as filtered and sorted${visible.length > pageRows.length ? `, ${pageRows.length} on screen` : ""}`,
    },
    // shortcut: the cohort PDF route takes the ZIP's query; use an api.ts helper if one is added.
    pdf: { href: zipUrl.replace("/api/reports/bundle.zip", "/api/cohort/pdf") },
    zip: { href: zipUrl, note: "every graded sheet, plus the cohort PDF" },
    whatsapp: `Available on ${user.role === "admin" ? "Cohort intelligence" : "the Dashboard"}`,
  };
  const scoped = batchId !== null || rubricId !== null || demoExcluded;
  const statusWords: string[] = Object.values(URGENCY_LABELS);
  const narrowing = describeNarrowing(params).map((p) => (statusWords.includes(p) ? p.toLowerCase() : p));
  const filterProps = {
    allPapersLabel: "Latest paper each",
    defaultBatchId: user.role === "faculty" ? user.batchId : null,
  };
  const sampleToggle = mixed || demoExcluded ? (
    <label className="inline-flex h-11 items-center gap-2 text-sm font-semibold text-heading sm:h-9">
      <input
        type="checkbox"
        checked={!demoExcluded}
        onChange={(e) => setParams({ demo: e.target.checked ? null : "exclude", student: null })}
        className={cn("size-4 rounded-tag border-border-strong accent-primary", focusRing)}
      />
      Show sample students
    </label>
  ) : null;
  const refreshButton = (
    <button
      type="button"
      className={cn(btn.secondary, "w-11 shrink-0 px-0 sm:w-9")}
      onClick={() => setNonce((n) => n + 1)}
      disabled={loading}
      aria-label="Refresh"
      title="Refresh"
    >
      <RefreshCw className={cn("size-4", loading && "animate-spin motion-reduce:animate-none")} strokeWidth={1.75} aria-hidden />
    </button>
  );

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="Students & interventions"
        description={tab === "topics"
          ? "Chapters where students are below 60% · log an intervention, then assign a retest."
          : user.role === "admin"
          ? "Find students who need support, by batch and paper."
          : "Individual student view · latest paper per student and who needs you first."}
      />
      <Tabs value={tab} onValueChange={(value) => setParams({ tab: value === "topics" ? "topics" : null })} className="space-y-3.5">
      <TabList label="Students & interventions" className="grid-cols-2 sm:max-w-lg">
        <Tab value="students" icon={Users}>Students</Tab>
        <Tab value="topics" icon={Target}>Chapters to re-teach</Tab>
      </TabList>
      {/* The demo's filter bar: one white card with the scope selects and the page's tools; on phones one
          scope button that opens the selects in a sheet, as on the Dashboard. */}
      <div className={cn(panel, "hidden gap-3 p-3 sm:flex sm:flex-row sm:flex-wrap sm:items-end print:hidden")}>
        <FilterBar show={["batch", "test"]} {...filterProps} className="min-w-0 sm:flex-1" />
        {sampleToggle}
        <div className="flex items-center gap-2 sm:ml-auto">
          <ExportMenu scope={exportScope} items={exportItems} />
          {refreshButton}
        </div>
      </div>
      <div className="flex min-w-0 gap-2 sm:hidden print:hidden">
        <button type="button" onClick={() => setScopeSheet(true)} aria-haspopup="dialog" aria-expanded={scopeSheet}
          className={cn(btn.secondary, "h-auto min-h-11 min-w-0 flex-1 justify-start py-2 text-left")}>
          {loading ? <LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden /> : <SlidersHorizontal className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />}
          <span className="min-w-0 truncate" title={exportScope}>{exportScope}</span>
        </button>
        <Popover label={<span className="sr-only">Export</span>} chevron={false} buttonClassName={cn(btn.secondary, "size-11 px-0")}
          icon={<Download className="size-4" strokeWidth={1.75} aria-hidden />}>
          {(close) => <ExportList scope={exportScope} items={exportItems} close={close} />}
        </Popover>
        {refreshButton}
      </div>
      <Dialog open={scopeSheet} onClose={() => setScopeSheet(false)} title="Batch and paper" variant="drawer"
        footer={<button type="button" onClick={() => setScopeSheet(false)} className={cn(btn.primary, "min-h-11 w-full")}>Show students</button>}>
        {scopeSheet ? <div className="grid gap-4"><FilterBar show={["batch", "test"]} {...filterProps} />{sampleToggle}</div> : null}
      </Dialog>

      <TabPanel value="students" className="space-y-3.5 pt-0">
      {failure ? (
        <ErrorState
          what={
            failure.status === 404 ? "The student list is not available on this server yet." : "Could not load the student list."
          }
          onRetry={() => setNonce((n) => n + 1)}
          detail={failure.status === 404 ? undefined : failure.error}
        />
      ) : null}

      {!roster || !summary ? (
        failure ? null : <StudentsSkeletonBody />
      ) : summary.students === 0 ? (
        <EmptyState
          title={scoped ? "No students in this batch and test." : "No students yet."}
          body={
            scoped
              ? "Students appear here once a sheet in this batch and test is marked."
              : "Upload printed answer sheets with their answer key on Intake. Each student appears here once their sheet is marked."
          }
          action={
            scoped ? (
              <button
                type="button"
                className={btn.secondary}
                onClick={() => setParams({ batch_id: null, rubric_id: null, demo: null, student: null })}
              >
                Show all batches and tests
              </button>
            ) : (
              <Link href={staff.intake()} className={btn.primary}>
                Open Intake & review
              </Link>
            )
          }
        />
      ) : (
        <div className={cn("space-y-3.5 transition-opacity duration-150 ease-out", loading && "opacity-70")} aria-busy={loading}>
          <section id="roster" aria-label="Roster" className="scroll-mt-4 space-y-3">
              <div className="space-y-3">
                <RosterToolbar summary={summary} counts={counts} params={params} topics={roster.topics} onChange={setParams} />
                {narrowed ? (
                  <p className="flex flex-wrap items-center gap-x-3 text-dense tabular-nums text-fg-muted" role="status">
                    <span>
                      {visible.length} of {plural(summary.students, "student")}: {narrowing.join(", ")}.
                    </span>
                    <button type="button" onClick={clearNarrowing} className={cn(btn.quiet, "h-11 px-2 sm:h-8")}>
                      Clear filters
                    </button>
                  </p>
                ) : null}
                {visible.length === 0 ? (
                  <EmptyState
                    title="No students match these filters."
                    action={
                      <button type="button" className={btn.secondary} onClick={clearNarrowing}>
                        Clear filters
                      </button>
                    }
                  />
                ) : (
                  <>
                    <RosterTable
                      rows={pageRows}
                      tag={demoTag}
                      versioned={versioned}
                      onOpen={openStudent}
                      onLog={(row) => setLogTarget({ row })}
                      detail={detail}
                      caption={[
                        `Showing ${pageRows.length} of ${summary.students}`,
                        plural(summary.sheets, "sheet"),
                        summary.demo_students > 0 ? `${summary.demo_students} sample students` : "",
                        `sorted by ${SORT_LABELS[params.sort].toLowerCase()}`,
                        narrowed ? narrowing.join(", ") : "",
                      ].filter(Boolean).join(" · ")}
                    />
                    {visible.length > PAGE ? (
                      <button
                        type="button"
                        className={cn(btn.secondary, "w-full sm:w-auto print:hidden")}
                        onClick={() => setShowAllFor(showAll ? null : listKey)}
                      >
                        {showAll ? "Show fewer" : `View all ${visible.length}`}
                      </button>
                    ) : null}
                  </>
                )}
              </div>
          </section>
        </div>
      )}
      </TabPanel>
      <TabPanel value="topics" className="pt-0">
        <TopicsView
          rows={rows}
          batchId={batchId}
          rubricId={rubricId}
          branchId={branchId}
          refreshKey={nonce + actionsRefresh}
          onOpen={openStudent}
          onLogged={() => {
            setNonce((n) => n + 1);
            setActionsRefresh((n) => n + 1);
          }}
        />
      </TabPanel>
      </Tabs>

      <Toast toast={toast} onClose={closeToast} />

      <StudentDrawer
        row={selectedRow}
        scoped={batchId !== null || rubricId !== null}
        versioned={versioned}
        onClose={closeStudent}
        onLog={(target) => setLogTarget(target)}
        refreshKey={actionsRefresh}
      />
      <LogActionDialog target={logTarget} onClose={() => setLogTarget(null)} onRecorded={onRecorded} />
    </div>
  );
}
