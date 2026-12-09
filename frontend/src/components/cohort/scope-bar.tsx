"use client";

import type { RefObject } from "react";
import { FileArchive, FileDown, LoaderCircle, MessageCircle, RefreshCw, Share2 } from "lucide-react";
import { useHealth } from "@/components/app-shell";
import { menuItem, Popover } from "@/components/shared/popover";
import { btn, field, label as labelCls, link, Notice } from "@/components/ui";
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
 * the batch's exam date, and the Share menu. While a new scope loads, a spinner says so.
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
  const query: CohortViewQuery = { batch_id: params.batchId, test_id: params.view === "all" ? null : scope?.test_id };
  const batchName = batches?.find((b) => b.id === params.batchId)?.name ?? scope?.batch_name ?? "this batch";

  return (
    <div className="demo-filters grid min-w-0 grid-cols-2 items-end gap-2.5 rounded-panel border border-border bg-surface p-3 shadow-panel min-[701px]:grid-cols-[minmax(140px,.8fr)_minmax(200px,1.5fr)_auto] min-[1101px]:grid-cols-[minmax(120px,.8fr)_minmax(180px,1.7fr)_auto_auto] [&_select]:bg-control">
      <label className="col-span-2 flex min-w-0 flex-col gap-1 min-[701px]:col-span-1">
        <span className={labelCls}>Batch</span>
        <select
          className={field}
          value={params.batchId ?? ""}
          onChange={(e) =>
            update(
              e.target.value
                ? { batch_id: e.target.value, rubric_id: null, view: null }
                : { batch_id: null, rubric_id: null, view: "all" },
            )
          }
        >
          <option value="">All batches</option>
          {(batches ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
          {params.batchId !== null && batches && !batches.some((b) => b.id === params.batchId) ? (
            <option value={params.batchId}>{scope?.batch_name ?? `Batch ${params.batchId}`}</option>
          ) : null}
        </select>
      </label>
      <label className="col-span-2 flex min-w-0 flex-col gap-1 min-[701px]:col-span-1">
        <span className={cn(labelCls, "flex items-center gap-2")}>
          Paper
          {isLatest ? <span className="font-normal">(the latest)</span> : null}
          {switching ? (
            <span role="status" className="inline-flex items-center gap-1 font-normal">
              <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden />
              Loading
            </span>
          ) : null}
        </span>
        <select
          ref={testRef}
          className={field}
          value={current}
          onChange={(e) =>
            update(e.target.value === "all" ? { rubric_id: null, view: "all" } : { rubric_id: e.target.value, view: null })
          }
        >
          {options.map((t) => (
            <option key={t.test_id} value={t.test_id}>
              {optionLabel(t)}
            </option>
          ))}
          {!listed && current !== "all" && current !== "" ? (
            <option value={current}>
              {scope?.short_name ?? scope?.test_name ?? `Paper ${current}`}
              {params.batchId !== null ? ` (not sat by ${batchName})` : ""}
            </option>
          ) : null}
          {current === "" ? <option value="">Choose a paper</option> : null}
          <option value="all">Latest paper each</option>
        </select>
      </label>
      {scope?.batch_id != null && cohort.batch ? (
        <div className="col-span-2 flex min-w-0 flex-col gap-1 min-[701px]:col-span-1">
          <span className={labelCls} aria-hidden>
            {cohort.batch.exam || "NEET"} date
          </span>
          <ExamChip key={`${cohort.batch.id}-${cohort.batch.exam_date ?? ""}`} batch={cohort.batch} onSaved={onExamSaved} />
        </div>
      ) : null}
      <div className="col-span-2 flex min-w-0 items-center justify-between gap-2.5 min-[701px]:col-span-3 min-[1101px]:col-span-1">
        <div role="status" className="flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-control bg-live px-3 py-2 text-xs text-live-foreground">
          <span className="flex items-center gap-1.5 font-bold"><span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />{switching ? "Updating Scope" : "Live Scope"}</span>
          <span className="mt-0.5 line-clamp-2 break-words text-fg-muted" title={`${plural(n, "graded student")} · ${scope?.mode === "sitting" ? scope.short_name ?? "One paper" : "Latest papers"}`}>{plural(n, "graded student")} · {scope?.mode === "sitting" ? scope.short_name ?? "One paper" : "Latest papers"}</span>
        </div>
        <Popover
          align="right"
          disabled={n === 0}
          title={n === 0 ? "No graded sheets in this view" : undefined}
          buttonClassName={cn(btn.secondary, "shrink-0 whitespace-nowrap")}
          icon={<Share2 className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />}
          label="Share"
        >
          {(close) => (
            <ul className="space-y-0.5" aria-label="Share">
              <li>
                <a href={cohortViewPdfUrl(query)} download onClick={close} className={menuItem}>
                  <FileDown className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
                  Cohort PDF ({scope?.mode === "sitting" ? "this paper" : "this view"})
                </a>
              </li>
              <li>
                <a href={cohortViewBundleUrl(query)} download onClick={close} className={menuItem}>
                  <FileArchive className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
                  All {plural(n, "student report")} (ZIP)
                </a>
              </li>
              <li>
                <button
                  type="button"
                  className={menuItem}
                  onClick={() => {
                    close();
                    onWhatsApp();
                  }}
                >
                  <MessageCircle className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
                  <span>
                    Send reports on WhatsApp <span className="text-xs text-fg-muted">(simulated)</span>
                  </span>
                </button>
              </li>
            </ul>
          )}
        </Popover>
        {onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh cohort data now"
            title={refreshHint}
            className={cn(btn.secondary, "w-11 px-0 sm:w-9")}
          >
            <RefreshCw
              className={cn("size-4 shrink-0", refreshing && "animate-spin motion-reduce:animate-none")}
              strokeWidth={1.75}
              aria-hidden
            />
          </button>
        ) : null}
      </div>
    </div>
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
