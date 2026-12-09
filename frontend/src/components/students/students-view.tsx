"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { Download, FileArchive, FileSpreadsheet, HandHeart, RefreshCw, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { FilterBar, useDashboardFilters } from "@/components/shared/filter-bar";
import { menuItem, Popover } from "@/components/shared/popover";
import { URGENCY_LABELS } from "@/components/shared/urgency-badge";
import { useSession } from "@/components/shell/session-context";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { btn, focusRing, link, panel, tab as tabClass, tabList } from "@/components/ui/styles";
import { TabLabel } from "@/components/ui/tabs";
import { Toast, type ToastMessage } from "@/components/ui/toast";
import { bundleZipUrl, errorMessage, errorStatus, getStudentRoster } from "@/lib/api";
import { plural } from "@/lib/format";
import type { RosterRow, StudentRoster, Urgency } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActFirst } from "./act-first";
import { demoTagFor } from "./bits";
import { downloadCsv } from "./export-csv";
import { fmtDate, isoDay, shortOf, studentParam, versionedNames } from "./format";
import { LogActionDialog, type LogTarget } from "./log-action-dialog";
import { normalizeRoster } from "./normalize-roster";
import {
  actFirstRows,
  describeNarrowing,
  filterRows,
  isNarrowed,
  readRosterParams,
  readTab,
  segmentCounts,
  sortRows,
} from "./roster-logic";
import { RosterTable, type RosterDetail } from "./roster-table";
import { RosterToolbar, type ParamUpdate } from "./roster-toolbar";
import { ScoreSpread } from "./score-spread";
import { StudentDrawer } from "./student-drawer";
import { StudentsSkeletonBody } from "./students-skeleton";
import { SummaryTiles, type TileKey } from "./summary-tiles";
import { TopicsView } from "./topics-view";

/** Rows shown before "Show all" (a short first screen; the band above carries the totals). */
const PAGE = 5;
const TABS = [
  ["students", "Students", Users],
  ["topics", "Interventions & retests", HandHeart],
] as const;

type Loaded = { key: string; roster: StudentRoster } | { key: string; error: string; status: number | null };

function scrollToRoster() {
  const el = document.getElementById("roster");
  if (!el) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** Where the figures come from, said once: students, sheets, the paper(s) and the last upload. */
function basisLine(roster: StudentRoster): string {
  const { summary, rows } = roster;
  const latest = rows.flatMap((r) => (r.latest ? [r.latest] : []));
  const tests = new Set(latest.map((p) => shortOf(p)));
  const last = latest.reduce<string | null>((max, p) => (max === null || p.date > max ? p.date : max), null);
  const parts = [`${plural(summary.students, "student")}, ${plural(summary.sheets, "sheet")}.`];
  if (latest.length) {
    parts.push(
      `Latest paper per student: ${tests.size === 1 ? [...tests][0] : `${tests.size} tests`}, last uploaded ${fmtDate(last)}.`,
    );
  }
  if (summary.demo_students > 0) {
    parts.push(
      summary.demo_students === summary.students
        ? "All are synthetic demo records."
        : `${summary.demo_students} of ${summary.students} are synthetic demo records.`,
    );
  }
  return parts.join(" ");
}

/** /students: one row per student. Reads its state from the URL, so the page renders it inside <Suspense>. */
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
  const [nonce, setNonce] = useState(0);
  const key = `${batchId}|${rubricId}|${demoExcluded}#${nonce}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [roster, setRoster] = useState<StudentRoster | null>(null);
  const [logTarget, setLogTarget] = useState<LogTarget | null>(null);
  const [actionsRefresh, setActionsRefresh] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);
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

  useEffect(() => {
    let cancelled = false;
    getStudentRoster({ batch_id: batchId, rubric_id: rubricId, demo: demoExcluded ? false : null })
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
  }, [key, batchId, rubricId, demoExcluded]);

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
  const flagged = useMemo(() => actFirstRows(rows), [rows]);
  const versioned = useMemo(() => versionedNames(rows), [rows]);
  const counts = useMemo(() => segmentCounts(rows, params), [rows, params]);
  const summary = roster?.summary ?? null;
  const needAction = roster?.topics.filter((topic) => !topic.subject_level && topic.below_60 > 0).length ?? 0;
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

  const activeTile: TileKey | null =
    params.urgency === "at_risk" && !params.view
      ? "at_risk"
      : params.view === "trend"
        ? "moving"
        : params.view === "technique"
          ? "technique"
          : params.view === "waiting"
            ? "waiting"
            : null;
  // A band figure always shows its rows (it is a link, not a toggle); "Clear filters" undoes it.
  const selectTile = (tile: TileKey) => {
    const base = { tab: null, topic: null, release: null, q: null };
    if (tile === "at_risk") setParams({ ...base, urgency: "at_risk", view: null, sort: null });
    if (tile === "moving") setParams({ ...base, urgency: null, view: "trend", sort: null });
    if (tile === "technique") setParams({ ...base, urgency: null, view: "technique", sort: "marks_lost" });
    if (tile === "waiting") setParams({ ...base, urgency: null, view: "waiting", sort: null });
  };
  const releaseActive = params.release === "unreleased" && !params.view && !params.urgency;
  const selectRelease = () =>
    setParams({ release: "unreleased", view: null, urgency: null, topic: null, tab: null, sort: null, q: null });
  const pickStatus = (u: Urgency) => {
    setParams({ urgency: params.urgency === u ? null : u, view: null, topic: null, release: null, tab: null });
    scrollToRoster();
  };

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const at = TABS.findIndex(([k]) => k === tab);
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? TABS.length - 1
          : (at + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
    const k = TABS[next][0];
    setParams({ tab: k === "students" ? null : k });
    requestAnimationFrame(() => document.getElementById(`tab-${k}`)?.focus());
  };
  const detail: RosterDetail =
    params.view === "technique" || params.sort === "marks_lost"
      ? "technique"
      : params.view === "waiting"
        ? "waiting"
        : params.release
          ? "release"
          : null;

  const onRecorded = () => {
    const name = logTarget?.row.student_name;
    setLogTarget(null);
    setNonce((n) => n + 1);
    setActionsRefresh((n) => n + 1);
    setToast({ kind: "success", message: name ? `Action logged for ${name}.` : "Action logged." });
  };

  const exportCsv = () => {
    const scope = [batchId ? `batch${batchId}` : "all-batches", rubricId ? `test${rubricId}` : null].filter(Boolean).join("_");
    downloadCsv(visible, `3iLens_students_${scope}_${isoDay(new Date().toISOString()).replace(/-/g, "")}.csv`);
  };

  const firstHeldId = rows.find((r) => r.pending)?.pending?.submission_id ?? null;
  const pageRows = showAll ? visible : visible.slice(0, PAGE);
  const scoped = batchId !== null || rubricId !== null || demoExcluded;
  const statusWords: string[] = Object.values(URGENCY_LABELS);
  const narrowing = describeNarrowing(params).map((p) => (statusWords.includes(p) ? p.toLowerCase() : p));

  return (
    <div className="space-y-3.5">
      <PageHeader
        breadcrumbs={user.role === "faculty" && tab === "students" ? (
          <Breadcrumbs items={[{ label: "Cohort intelligence", href: staff.cohort() }, { label: "Students" }]} />
        ) : undefined}
        title={tab === "topics" ? "Interventions & retests" : user.role === "admin" ? "Roster & enrollment" : "Students"}
        description={tab === "topics"
          ? "Chapters where students are below 60% · create an intervention, then retest."
          : user.role === "admin"
          ? "Students from graded sheets, by batch · membership, CSV roster import and seats are not in this demo."
          : "Individual student view · latest paper per student and who needs you first."}
      />
      {/* The demo's filter bar: one white card with the scope selects and the page's tools. */}
      <div className={cn(panel, "flex flex-col gap-3 p-3 sm:flex-row sm:flex-wrap sm:items-end print:hidden")}>
        <FilterBar show={["batch", "test"]} className="min-w-0 sm:flex-1" />
        {mixed || demoExcluded ? (
          <label className="inline-flex h-11 items-center gap-2 text-sm font-semibold text-heading sm:h-9">
            <input
              type="checkbox"
              checked={!demoExcluded}
              onChange={(e) => setParams({ demo: e.target.checked ? null : "exclude", student: null })}
              className={cn("size-4 rounded-tag border-border-strong accent-primary", focusRing)}
            />
            Include demo data
          </label>
        ) : null}
        <div className="flex items-center gap-2 sm:ml-auto">
          <Popover
            label="Export"
            icon={<Download className="size-4" strokeWidth={1.75} aria-hidden />}
            buttonClassName={btn.secondary}
          >
            {(close) => (
              <>
                <button
                  type="button"
                  className={menuItem}
                  disabled={visible.length === 0}
                  onClick={() => {
                    exportCsv();
                    close();
                  }}
                >
                  <FileSpreadsheet className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
                  <span>
                    Roster (CSV)
                    <span className="block text-xs text-fg-muted">
                      {plural(visible.length, "student")} as filtered and sorted
                      {visible.length > pageRows.length ? `, ${pageRows.length} on screen` : ""}
                    </span>
                  </span>
                </button>
                <a href={bundleZipUrl({ batch_id: batchId, rubric_id: rubricId })} className={menuItem} onClick={close}>
                  <FileArchive className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
                  <span>
                    Report PDFs (ZIP)
                    <span className="block text-xs text-fg-muted">
                      Every graded sheet in this batch and test, plus the cohort PDF
                    </span>
                  </span>
                </a>
              </>
            )}
          </Popover>
          <button
            type="button"
            className={cn(btn.secondary, "w-11 px-0 sm:w-9")}
            onClick={() => setNonce((n) => n + 1)}
            disabled={loading}
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw
              className={cn("size-4", loading && "animate-spin motion-reduce:animate-none")}
              strokeWidth={1.75}
              aria-hidden
            />
          </button>
        </div>
      </div>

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
          {tab === "students" ? <SummaryTiles
            summary={summary}
            active={activeTile}
            onSelect={selectTile}
            releaseActive={releaseActive}
            onRelease={selectRelease}
            basis={basisLine(roster)}
          /> : null}

          <div role="tablist" aria-label="Student views" className={cn(tabList, "grid-cols-2 sm:grid-cols-2 print:hidden")}>
            {TABS.map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                role="tab"
                id={`tab-${k}`}
                aria-selected={tab === k}
                aria-controls={`panel-${k}`}
                tabIndex={tab === k ? 0 : -1}
                onKeyDown={onTabKey}
                onClick={() => setParams({ tab: k === "students" ? null : k })}
                title={label}
                className={cn(tabClass, "gap-1.5 [&>span:first-of-type]:whitespace-nowrap [&>span:first-of-type>span]:truncate")}
              >
                <Icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
                <TabLabel>{label}</TabLabel>
                <span title={k === "topics" ? "Chapters that need action" : "Students in scope"} className="shrink-0 whitespace-nowrap text-xs font-normal tabular-nums text-current opacity-75">
                  {k === "students" ? summary.students : needAction}
                </span>
              </button>
            ))}
          </div>

          {tab === "students" ? (
          <>
          <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-12">
            <div className="grid min-w-0 xl:col-span-8">
              <ActFirst
                flagged={flagged}
                summary={summary}
                firstHeldId={firstHeldId}
                onOpen={openStudent}
                onLog={(row) => setLogTarget({ row })}
                onShowAll={() => {
                  setParams({ view: "flagged", urgency: null, topic: null, q: null, release: null, sort: null, tab: null });
                  scrollToRoster();
                }}
              />
            </div>
            <div className="grid min-w-0 xl:col-span-4">
              <ScoreSpread rows={rows} active={params.urgency} onPick={pickStatus} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-dense text-fg-muted">
            <button type="button" onClick={() => setParams({ tab: "topics" })} className={cn(link, "inline-flex min-h-11 items-center whitespace-nowrap min-[701px]:min-h-0")}>Chapter gaps → Interventions & retests</button>
            <Link href={staff.cohort()} className={cn(link, "inline-flex min-h-11 items-center whitespace-nowrap min-[701px]:min-h-0")}>Marks lost by subject → Cohort intelligence</Link>
          </div>
          </>
          ) : null}

          <section id="roster" aria-label="Roster" className="scroll-mt-4 space-y-3">
            {tab === "topics" ? (
              <div role="tabpanel" id="panel-topics" aria-labelledby="tab-topics">
                <TopicsView
                  topics={roster.topics}
                  rows={rows}
                  batchId={batchId}
                  refreshKey={actionsRefresh}
                  onOpen={openStudent}
                  onLogged={() => {
                    setNonce((n) => n + 1);
                    setActionsRefresh((n) => n + 1);
                  }}
                />
              </div>
            ) : (
              <div role="tabpanel" id="panel-students" aria-labelledby="tab-students" className="space-y-3">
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
                    />
                    {visible.length > PAGE ? (
                      <button
                        type="button"
                        className={cn(btn.secondary, "w-full sm:w-auto print:hidden")}
                        onClick={() => setShowAllFor(showAll ? null : listKey)}
                      >
                        {showAll ? `Show the first ${PAGE}` : `Show all ${visible.length}`}
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      )}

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
