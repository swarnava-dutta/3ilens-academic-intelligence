"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Modal } from "@/components/report/dialog";
import { Popover } from "@/components/shared/popover";
import { btn, field, focusRing, label as labelClass, tabList } from "@/components/ui/styles";
import type { RosterSummary, RosterTopic, Urgency } from "@/lib/types";
import { cn } from "@/lib/utils";
import { WEAK_MASTERY } from "./format";
import { SORT_LABELS, type ReleaseFilter, type RosterParams, type RosterSort, type segmentCounts } from "./roster-logic";

export type ParamUpdate = Record<string, string | null>;

const selectClass = cn(field, "w-auto px-2");

type Segment = { key: string; label: string; count: number; checked: boolean; apply: ParamUpdate; apart?: boolean };
type SegmentCounts = ReturnType<typeof segmentCounts>;

/** Status segments (a partition), then the "No action yet" toggle set apart; each count is the rows that
 * segment shows under the other active filters. */
function segments(summary: RosterSummary, counts: SegmentCounts, p: RosterParams): Segment[] {
  const urgency = (u: Urgency, label: string): Segment => ({
    key: u,
    label,
    count: counts[u],
    checked: p.urgency === u,
    apply: { urgency: u, view: p.view === "ungraded" || p.view === "flagged" ? null : p.view },
  });
  const out: Segment[] = [
    {
      key: "all",
      label: "All",
      count: counts.all,
      checked: !p.urgency && p.view !== "ungraded" && p.view !== "flagged",
      apply: { urgency: null, view: p.view === "ungraded" || p.view === "flagged" ? null : p.view },
    },
    urgency("at_risk", "At risk"),
    urgency("needs_attention", "Needs attention"),
    urgency("on_track", "On track"),
  ];
  if (summary.ungraded > 0) {
    out.push({
      key: "ungraded",
      label: "Not graded",
      count: counts.ungraded,
      checked: p.view === "ungraded",
      apply: { urgency: null, view: "ungraded" },
    });
  }
  const flagged = p.view === "flagged";
  out.push({ key: "flagged", label: "No action yet", count: counts.flagged, checked: flagged, apply: { urgency: null, view: flagged ? null : "flagged" }, apart: true });
  return out;
}

function FilterFields({
  params,
  topics,
  onChange,
  idPrefix,
}: {
  params: RosterParams;
  topics: RosterTopic[];
  onChange: (u: ParamUpdate) => void;
  idPrefix: string;
}) {
  const names = [...topics].map((t) => t.topic).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  if (params.topic && !names.includes(params.topic)) names.unshift(params.topic);
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-view`} className={labelClass}>Student evidence</label>
        <select id={`${idPrefix}-view`} className={field} value={params.view ?? ""} onChange={(e) => onChange({ view: e.target.value || null, urgency: null })}>
          <option value="">All students</option>
          <option value="flagged">No action yet</option>
          <option value="trend">Moved 5+ points</option>
          <option value="technique">Exam technique flagged</option>
          <option value="waiting">Sheets needing attention</option>
          <option value="ungraded">Not graded yet</option>
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-topic`} className={labelClass}>
          Weak chapter (latest paper below {WEAK_MASTERY}%)
        </label>
        <select
          id={`${idPrefix}-topic`}
          className={field}
          value={params.topic ?? ""}
          onChange={(e) => onChange({ topic: e.target.value || null })}
        >
          <option value="">Any chapter</option>
          {names.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-release`} className={labelClass}>
          Release
        </label>
        <select
          id={`${idPrefix}-release`}
          className={field}
          value={params.release ?? ""}
          onChange={(e) => onChange({ release: (e.target.value as ReleaseFilter) || null })}
        >
          <option value="">All</option>
          <option value="unreleased">Not released</option>
          <option value="released">Released</option>
        </select>
      </div>
    </div>
  );
}

function SortSelect({ params, onChange, id, className }: { params: RosterParams; onChange: (u: ParamUpdate) => void; id: string; className?: string }) {
  return (
    <select
      id={id}
      className={cn(selectClass, className)}
      value={params.sort}
      onChange={(e) => onChange({ sort: e.target.value === "priority" ? null : (e.target.value as RosterSort) })}
    >
      {(Object.keys(SORT_LABELS) as RosterSort[]).map((s) => (
        <option key={s} value={s}>
          {SORT_LABELS[s]}
        </option>
      ))}
    </select>
  );
}

/** Segmented urgency control, name search, sort and the extra filters (a sheet on phones). */
export function RosterToolbar({
  summary,
  counts,
  params,
  topics,
  onChange,
}: {
  summary: RosterSummary;
  counts: SegmentCounts;
  params: RosterParams;
  topics: RosterTopic[];
  onChange: (u: ParamUpdate) => void;
}) {
  const ids = useId();
  const [text, setText] = useState(params.q);
  const [syncedQ, setSyncedQ] = useState(params.q);
  const [sent, setSent] = useState(params.q);
  const [sheet, setSheet] = useState(false);
  if (params.q !== syncedQ) {
    setSyncedQ(params.q);
    // Changed elsewhere (Clear, back button), not by this box's own debounce: show it.
    if (params.q !== sent) {
      setSent(params.q);
      setText(params.q);
    }
  }

  useEffect(() => {
    const value = text.trim() ? text : "";
    if (value === params.q) return;
    const t = setTimeout(() => {
      setSent(value);
      onChange({ q: value || null });
    }, 250);
    return () => clearTimeout(t);
  }, [text, params.q, onChange]);

  const extra = (params.topic ? 1 : 0) + (params.release ? 1 : 0) + (params.view ? 1 : 0);
  const mobileExtra = extra + (params.sort !== "priority" ? 1 : 0);

  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between print:hidden">
      <div
        role="group"
        aria-label="Students by status"
        className={cn(tabList, "max-w-full gap-1 sm:flex sm:flex-wrap sm:self-start sm:rounded-control sm:border sm:border-tab-border sm:bg-tab sm:p-0.5")}
      >
        {segments(summary, counts, params).map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={s.checked}
            onClick={() => onChange(s.apply)}
            className={cn(
              "inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border px-2.5 text-sm font-semibold transition-colors duration-150 ease-out sm:h-8 sm:justify-start",
              "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
              s.apart && "relative ml-2.5 before:absolute before:inset-y-1.5 before:-left-[7px] before:w-px before:bg-tab-border",
              s.checked
                ? "border-transparent bg-tab-active text-white shadow-[inset_0_-3px_0_var(--color-tab-underline)]"
                : "border-transparent text-heading hover:border-tab-border hover:bg-accent-50 max-sm:border-tab-border max-sm:bg-tab",
            )}
          >
            {s.label}
            <span className={cn("tabular-nums font-normal", s.checked ? "text-on-ink-muted" : "text-fg-muted")}>{s.count}</span>
          </button>
        ))}
      </div>

      <div className="flex min-w-0 items-center gap-2">
        <label className="relative min-w-0 flex-1 xl:w-56 xl:flex-none">
          <span className="sr-only">Search by name or roll number</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-muted"
            strokeWidth={1.75}
            aria-hidden
          />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Name or roll no."
            className={cn(field, "pr-9 pl-8 [&::-webkit-search-cancel-button]:hidden")}
          />
          {text ? (
            <button
              type="button"
              onClick={() => setText("")}
              aria-label="Clear search"
              className={cn(
                "absolute top-1/2 right-0.5 grid size-9 -translate-y-1/2 place-items-center rounded-control text-fg-muted hover:text-heading sm:size-8",
                focusRing,
              )}
            >
              <X className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
          ) : null}
        </label>

        <label className="hidden items-center gap-2 sm:flex">
          <span className="text-xs font-bold text-heading">Sort</span>
          <SortSelect params={params} onChange={onChange} id={`${ids}-sort`} />
        </label>

        <div className="hidden sm:block">
          <Popover
            label={<span>More filters{extra ? ` (${extra})` : ""}</span>}
            icon={<SlidersHorizontal className="size-4" strokeWidth={1.75} aria-hidden />}
            buttonClassName={cn(btn.secondary, extra > 0 && "border-primary bg-primary-soft text-primary-soft-foreground")}
            panelClassName="w-72 p-3"
          >
            <FilterFields params={params} topics={topics} onChange={onChange} idPrefix={`${ids}-pop`} />
          </Popover>
        </div>

        <button
          type="button"
          onClick={() => setSheet(true)}
          className={cn(btn.secondary, "shrink-0 sm:hidden", mobileExtra > 0 && "border-primary bg-primary-soft text-primary-soft-foreground")}
        >
          <SlidersHorizontal className="size-4" strokeWidth={1.75} aria-hidden />
          Filters{mobileExtra ? ` (${mobileExtra})` : ""}
        </button>
      </div>

      <Modal open={sheet} onClose={() => setSheet(false)} title="Sort and filter students">
        <div className="space-y-3">
          <div className="space-y-1">
            <label htmlFor={`${ids}-msort`} className={labelClass}>
              Sort
            </label>
            <SortSelect params={params} onChange={onChange} id={`${ids}-msort`} className="w-full" />
          </div>
          <FilterFields params={params} topics={topics} onChange={onChange} idPrefix={`${ids}-sheet`} />
          <div className="flex justify-end pt-1">
            <button type="button" className={btn.primary} onClick={() => setSheet(false)}>
              Show students
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
