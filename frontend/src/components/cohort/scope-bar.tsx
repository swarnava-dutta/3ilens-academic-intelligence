"use client";

import { useState, type RefObject } from "react";
import { Download, FileArchive, FileDown, LoaderCircle, MessageCircle, MoreHorizontal, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useHealth } from "@/components/app-shell";
import { useSearchParams } from "next/navigation";
import { menuItem, Popover } from "@/components/shared/popover";
import { btn, Dialog, field, label as labelCls, link, Notice } from "@/components/ui";
import { cohortViewBundleUrl, cohortViewPdfUrl, type CohortViewQuery } from "@/lib/api";
import { plural } from "@/lib/format";
import type { Cohort, CohortSitting } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExamChip } from "./exam-date-card";
import { dayMonth } from "./format";
import type { CohortParams, ParamPatch } from "./url";

interface TestOption {
  test_id: number;
  test_name: string;
  date: string;
  students: number;
  is_class: boolean;
}

/** One option per test: the batch's sittings, or (all batches) each test's sittings added up. */
function testOptions(sittings: CohortSitting[], batchId: number | null): TestOption[] {
  if (batchId !== null) return sittings.filter((s) => s.batch_id === batchId);
  const byTest = new Map<number, TestOption>();
  for (const s of sittings) {
    const row = byTest.get(s.test_id);
    if (!row) byTest.set(s.test_id, { ...s });
    else {
      row.students += s.students;
      if (s.date > row.date) row.date = s.date;
    }
  }
  return [...byTest.values()]
    .map((t) => ({ ...t, is_class: t.students >= 3 }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

function optionLabel(t: TestOption): string {
  return `${t.test_name}, ${dayMonth(t.date)}, ${plural(t.students, "student")}`;
}

/**
 * The page's context controls, on the canvas next to the title: batch and test (visible labels),
 * the batch's exam date, and the Export menu. While a new scope loads, a spinner says so.
 */
export function ScopeBar({
  cohort,
  params,
  update,
  switching,
  testRef,
  onExamSaved,
  onWhatsApp,
  onRefresh,
  refreshing = false,
  refreshHint = "Refresh cohort data now",
}: {
  cohort: Cohort;
  params: CohortParams;
  update: (patch: ParamPatch) => void;
  switching: boolean;
  /** The Paper select ("Pick a paper" links focus it). */
  testRef: RefObject<HTMLSelectElement | null>;
  onExamSaved: () => Promise<void> | void;
  onWhatsApp: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  refreshHint?: string;
  /** Kept for callers; the old-key note now lives in ScopeNotes. */
  onOpenKey?: () => void;
}) {
  const { batches } = useHealth();
  const searchParams = useSearchParams();
  const branch = Number(searchParams.get("branch_id"));
  const branchId = Number.isInteger(branch) && branch > 0 ? branch : null;
  const scope = cohort.scope;
  const sittings = cohort.sittings ?? [];
  const options = testOptions(sittings, params.batchId);
  // The URL may name any key version; the options are tests (family roots).
  const sameTest =
    scope !== null &&
    scope !== undefined &&
    params.rubricId !== null &&
    (scope.test_id === params.rubricId || scope.latest_rubric_id === params.rubricId || scope.rubric_ids.includes(params.rubricId));
  const current =
    params.view === "all" ? "all" : params.rubricId === null ? "" : String(sameTest ? scope.test_id : params.rubricId);
  const listed = options.some((o) => String(o.test_id) === current);
  const latestClass = options.find((o) => o.is_class);
  const isLatest = scope?.mode === "sitting" && latestClass !== undefined && latestClass.test_id === scope.test_id;
  const n = scope?.students ?? 0;
  const query: CohortViewQuery = { batch_id: params.batchId, branch_id: branchId, test_id: params.view === "all" ? null : scope?.test_id };
  const batchName = batches?.find((b) => b.id === params.batchId)?.name ?? scope?.batch_name ?? "this batch";

  const [sheetOpen, setSheetOpen] = useState(false);
  const scopeLabel = `${params.batchId === null ? "All batches" : batchName} · ${current === "all" || scope?.mode === "all" ? "Latest papers" : scope?.short_name ?? scope?.test_name ?? "Choose a paper"}`;
  const fields = (
    <>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={labelCls}>Batch</span>
        <select className={field} value={params.batchId ?? ""} onChange={(e) => update(e.target.value
          ? { batch_id: e.target.value, rubric_id: null, view: null }
          : { batch_id: null, rubric_id: null, view: "all" })}>
          <option value="">All batches</option>
          {(batches ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          {params.batchId !== null && !(batches ?? []).some((b) => b.id === params.batchId)
            ? <option value={params.batchId}>{scope?.batch_name ?? `Batch ${params.batchId}`}</option> : null}
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={labelCls}>Paper{isLatest ? " (the latest)" : ""}</span>
        <select ref={testRef} data-cohort-paper className={field} value={current} onChange={(e) => update(e.target.value === "all"
          ? { rubric_id: null, view: "all" } : { rubric_id: e.target.value, view: null })}>
          {options.map((t) => <option key={t.test_id} value={t.test_id}>{optionLabel(t)}</option>)}
          {!listed && current !== "all" && current !== "" ? <option value={current}>
            {scope?.short_name ?? scope?.test_name ?? `Paper ${current}`}{params.batchId !== null ? ` (not sat by ${batchName})` : ""}
          </option> : null}
          {current === "" ? <option value="">Choose a paper</option> : null}
          <option value="all">Latest paper each</option>
        </select>
      </label>
      {scope?.batch_id != null && cohort.batch ? <div className="flex min-w-0 flex-col gap-1">
        <span className={labelCls}>{cohort.batch.exam || "NEET"} date</span>
        <ExamChip key={`${cohort.batch.id}-${cohort.batch.exam_date ?? ""}`} batch={cohort.batch} onSaved={onExamSaved} />
      </div> : null}
    </>
  );
  const exportItems = (close: () => void) => (
    <>
      <a href={cohortViewPdfUrl(query)} download onClick={close} className={menuItem}>
        <FileDown className="size-4 shrink-0 text-fg-muted" aria-hidden />Cohort PDF
      </a>
      <a href={cohortViewBundleUrl(query)} download onClick={close} className={menuItem}>
        <FileArchive className="size-4 shrink-0 text-fg-muted" aria-hidden />
        <span>Student reports (ZIP) <span className="block text-xs text-fg-muted">{plural(n, "report")}</span></span>
      </a>
      <button type="button" className={menuItem} onClick={() => { close(); onWhatsApp(); }}>
        <MessageCircle className="size-4 shrink-0 text-fg-muted" aria-hidden />
        <span>Send reports on WhatsApp <span className="text-xs text-fg-muted">(simulated)</span></span>
      </button>
    </>
  );
  return (
    <>
      <div className="demo-filters hidden min-w-0 items-end gap-2.5 rounded-panel border border-border bg-surface p-3 shadow-panel min-[701px]:flex min-[701px]:flex-wrap [&_select]:bg-control [&>label]:flex-1">
        {fields}
        <Popover label="Export" disabled={n === 0} buttonClassName={btn.secondary} icon={<Download className="size-4" aria-hidden />}>
          {exportItems}
        </Popover>
        {onRefresh ? <button type="button" onClick={onRefresh} disabled={refreshing || switching} title={refreshHint}
          aria-label={refreshing || switching ? "Refreshing cohort data" : "Refresh cohort data"} className={cn(btn.secondary, "w-9 px-0")}>
          <RefreshCw className={cn("size-4", (refreshing || switching) && "animate-spin motion-reduce:animate-none")} strokeWidth={1.75} aria-hidden />
        </button> : null}
      </div>
      <div className="flex min-w-0 gap-2 min-[701px]:hidden">
        <button id="cohort-scope-trigger" type="button" onClick={() => setSheetOpen(true)}
          aria-haspopup="dialog" aria-expanded={sheetOpen} className={cn(btn.secondary, "h-auto min-h-11 min-w-0 flex-1 justify-start py-2 text-left")}>
          {switching || refreshing ? <LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden /> : <SlidersHorizontal className="size-4 shrink-0" aria-hidden />}
          <span className="min-w-0 truncate" title={scopeLabel}>{scopeLabel}</span>
        </button>
        <Popover label={<span className="sr-only">Export and refresh</span>} chevron={false} buttonClassName={cn(btn.secondary, "size-11 px-0")}
          icon={<MoreHorizontal className="size-4" aria-hidden />}>
          {(close) => <>
            {n > 0 ? exportItems(close) : <p className="px-3 py-2 text-xs text-fg-muted">No graded reports to export.</p>}
            {onRefresh ? <button type="button" className={menuItem} disabled={refreshing || switching} title={refreshHint}
              onClick={() => { close(); onRefresh(); }}><RefreshCw className="size-4 shrink-0" aria-hidden />{refreshing || switching ? "Refreshing" : "Refresh data"}</button> : null}
          </>}
        </Popover>
      </div>
      <Dialog open={sheetOpen} onClose={() => setSheetOpen(false)} title="Batch and paper" variant="drawer"
        footer={<button type="button" onClick={() => setSheetOpen(false)} className={cn(btn.primary, "min-h-11 w-full")}>Show results</button>}>
        <div className="demo-filters grid gap-4 [&_select]:bg-control">{fields}</div>
      </Dialog>
    </>
  );
}
/**
 * Sheets still graded with an older answer key. Scope guidance is part of ActionStrip.
 */
export function ScopeNotes({
  cohort,
  onOpenKey,
}: {
  cohort: Cohort;
  testRef: RefObject<HTMLSelectElement | null>;
  onOpenKey: () => void;
}) {
  const scope = cohort.scope;
  const oldKeys = (scope?.key_versions ?? []).filter((v) => !v.latest && v.sheets > 0);
  const oldSheets = oldKeys.reduce((sum, v) => sum + v.sheets, 0);
  if (oldSheets === 0) return null;
  return (
    <div className="space-y-2">
      {oldSheets > 0 ? (
        <Notice
          tone="warn"
          action={
            <button type="button" onClick={onOpenKey} className={cn(link, "text-sm")}>
              Re-grade them
            </button>
          }
        >
          {plural(oldSheets, "sheet is", "sheets are")} still graded with key {oldKeys.map((v) => v.version).join(", ")}.
        </Notice>
      ) : null}
    </div>
  );
}

