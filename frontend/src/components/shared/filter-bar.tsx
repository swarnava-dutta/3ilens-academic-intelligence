"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getFilters, type DashboardQuery } from "@/lib/api";
import type { DashboardFilters, Urgency } from "@/lib/types";
import { btn, field, label } from "@/components/ui/styles";
import { cn } from "@/lib/utils";
import { URGENCIES, URGENCY_LABELS } from "./urgency-badge";

type FilterKey = "batch" | "test" | "urgency" | "topic";

/** URL search-param name for each filter. */
const FILTER_PARAMS: Record<FilterKey, "batch_id" | "rubric_id" | "urgency" | "topic"> = {
  batch: "batch_id",
  test: "rubric_id",
  urgency: "urgency",
  topic: "topic",
};

const ALL_FILTERS: FilterKey[] = ["batch", "test", "urgency", "topic"];

function positiveId(value: string | null): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** DashboardQuery from URL search params (invalid values are ignored). */
function readDashboardQuery(params: { get(name: string): string | null }): DashboardQuery {
  const urgency = params.get("urgency");
  const topic = params.get("topic")?.trim();
  return {
    batch_id: positiveId(params.get("batch_id")),
    rubric_id: positiveId(params.get("rubric_id")),
    urgency: urgency && (URGENCIES as string[]).includes(urgency) ? (urgency as Urgency) : null,
    topic: topic ? topic : null,
  };
}

/**
 * Current dashboard filters from the URL (?batch_id&rubric_id&urgency&topic). Pass the
 * result straight to getStudents / getCohort / getSubmissions. Uses useSearchParams, so the
 * calling component must render inside <Suspense>.
 */
export function useDashboardFilters(): DashboardQuery {
  const searchParams = useSearchParams();
  const key = searchParams.toString();
  return useMemo(() => readDashboardQuery(new URLSearchParams(key)), [key]);
}

/**
 * The demo's filter fields: a bold label above each select. Two columns on phones; from 640 px the
 * fields share the row (each at least 9rem, at most 15rem, so a long test name cannot push the row
 * onto two lines; the browser truncates the shown text).
 */
const selectClass = cn(field, "w-full px-2 font-semibold text-heading sm:h-9");
const labelClass = "flex min-w-0 flex-col gap-1 sm:max-w-60 sm:min-w-36 sm:flex-[1_1_9rem]";
const labelText = cn(label, "text-xs text-heading");

/**
 * Batch / test / urgency / topic selects backed by GET /api/filters, each with a visible label above
 * it (the demo's filter bar fields). It has no box of its own: the page puts it in its filter card or
 * a panel's toolbar. State lives in the
 * URL search params, so views are shareable and survive reloads. Must be rendered inside
 * <Suspense>; renders nothing while /api/filters is loading or unavailable.
 */
export function FilterBar({
  show = ALL_FILTERS,
  className,
  allPapersLabel = "All papers",
  defaultBatchId = null,
}: {
  show?: FilterKey[];
  className?: string;
  /** Label of the empty Paper option, i.e. what the page shows with no paper picked. */
  allPapersLabel?: string;
  /** The batch the page opens on (a faculty user's own): on its own it is not a filter to clear. */
  defaultBatchId?: number | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = useDashboardFilters();
  const [options, setOptions] = useState<DashboardFilters | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getFilters()
      .then((data) => {
        if (!cancelled) setOptions(data);
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setParam = useCallback(
    (key: FilterKey, value: string | null) => {
      const next = new URLSearchParams(searchParams.toString());
      const param = FILTER_PARAMS[key];
      if (value) next.set(param, value);
      else next.delete(param);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams],
  );

  const clearAll = useCallback(() => {
    const next = new URLSearchParams(searchParams.toString());
    for (const key of show) next.delete(FILTER_PARAMS[key]);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [router, pathname, searchParams, show]);

  if (unavailable || !options) return null;

  const tests = (options.tests ?? []).filter(
    (t) => query.batch_id === null || query.batch_id === undefined || (t.batch_ids ?? []).includes(query.batch_id),
  );
  const active = show.some((key) => {
    const value = query[FILTER_PARAMS[key]];
    return value !== null && value !== undefined && value !== "" && !(key === "batch" && value === defaultBatchId);
  });

  return (
    <div
      role="group"
      aria-label="Filters"
      className={cn(
        "grid grid-cols-2 items-end gap-x-2.5 gap-y-2 sm:flex sm:flex-wrap sm:items-end print:hidden",
        className,
      )}
    >
      {show.includes("batch") ? (
        <label className={labelClass}>
          <span className={labelText}>Batch</span>
          <select
            className={selectClass}
            value={query.batch_id ?? ""}
            onChange={(e) => setParam("batch", e.target.value || null)}
          >
            <option value="">All batches</option>
            {(options.batches ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {show.includes("test") ? (
        <label className={labelClass}>
          <span className={labelText}>Paper</span>
          <select
            className={selectClass}
            value={query.rubric_id ?? ""}
            onChange={(e) => setParam("test", e.target.value || null)}
          >
            <option value="">{allPapersLabel}</option>
            {tests.map((t) => (
              <option key={t.rubric_id} value={t.rubric_id}>
                {t.name} ({t.version})
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {show.includes("urgency") ? (
        <label className={labelClass}>
          <span className={labelText}>Urgency</span>
          <select
            className={selectClass}
            value={query.urgency ?? ""}
            onChange={(e) => setParam("urgency", e.target.value || null)}
          >
            <option value="">Any urgency</option>
            {(options.urgencies?.length ? options.urgencies : URGENCIES).map((u) => (
              <option key={u} value={u}>
                {URGENCY_LABELS[u] ?? u}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {show.includes("topic") ? (
        <label className={labelClass}>
          <span className={labelText}>Topic</span>
          <select
            className={selectClass}
            value={query.topic ?? ""}
            onChange={(e) => setParam("topic", e.target.value || null)}
          >
            <option value="">All topics</option>
            {(options.topics ?? []).map((topic) => (
              <option key={topic} value={topic}>
                {topic}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {active ? (
        <button type="button" onClick={clearAll} className={cn(btn.quiet, "justify-self-start")}>
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
