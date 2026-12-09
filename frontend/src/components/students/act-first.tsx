"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { Target } from "lucide-react";
import { Sparkline } from "@/components/charts/sparkline";
import { EmptyState } from "@/components/ui/states";
import { btn, link, nameLink } from "@/components/ui/styles";
import { Panel } from "@/components/ui/panel";
import { plural } from "@/lib/format";
import type { RosterRow, RosterSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeltaChip } from "./bits";
import { fmtMarks, pct0, reportHref, rowKey, URGENCY_COLOR, WEAK_MASTERY, weakestTopic, whyFirst } from "./format";
import { trendTitle } from "./roster-table";

const MAX_ITEMS = 5;
/**
 * One grid for the header and every row, so the columns line up without a table. Every track has a
 * fixed or fractional size (the last one fits the "Log action" button), never `auto`: an auto track
 * would size to the header's empty cell and the rows' button differently and shift the columns.
 */
const COLS = "min-[701px]:grid min-[701px]:grid-cols-[minmax(10rem,1fr)_4.5rem_6.5rem_minmax(0,1.5fr)_6.5rem] min-[701px]:items-center min-[701px]:gap-x-4";
const COMPACT_COLS = "min-[701px]:grid min-[701px]:grid-cols-[minmax(12rem,2fr)_4.5rem_6.5rem_6.5rem] min-[701px]:items-center min-[701px]:gap-x-4";

/** "System of Particles and Rotational Motion ... 0%", then "4 Qs, 41 more below 60%". */
function Weakest({ row, lead }: { row: RosterRow; lead: boolean }) {
  const w = weakestTopic(row);
  if (!w) return null;
  const qs = `${w.topic.n} Q${w.topic.n === 1 ? "" : "s"}`;
  return (
    <>
      <p
        className={cn("flex min-w-0 items-baseline gap-2", lead ? "text-dense text-fg" : "text-xs text-fg-muted")}
        title={`${w.topic.topic} (${w.topic.subject}), ${pct0(w.topic.mastery)} on ${plural(w.topic.n, "question")}`}
      >
        <span className="min-w-0 truncate">
          {lead ? null : "Weakest: "}
          {w.topic.topic}
        </span>
        <span className="ml-auto shrink-0 tabular-nums">{pct0(w.topic.mastery)}</span>
      </p>
      <p className="truncate text-xs text-fg-muted">
        {qs}
        {w.more > 0 ? `, ${w.more} more below ${WEAK_MASTERY}%` : ""}
      </p>
    </>
  );
}

/** "Act on first": flagged students (tiers 1-4) in priority order, at most five, each with why it is
 * on the list and a one-click "Log action". The focal module of /students. */
export function ActFirst({
  flagged,
  summary,
  firstHeldId,
  onOpen,
  onLog,
  onShowAll,
}: {
  flagged: RosterRow[];
  summary: RosterSummary;
  /** A held / failed sheet to link to when nothing is graded yet. */
  firstHeldId: number | null;
  onOpen: (row: RosterRow, opener: HTMLElement) => void;
  onLog: (row: RosterRow) => void;
  onShowAll: () => void;
}) {
  const staff = useStaffRoutes();
  const shown = flagged.slice(0, MAX_ITEMS);
  const waiting = summary.held + summary.failed + summary.processing;
  const reasons = shown.map(whyFirst);
  // The same reason on every row is said once, in the description, not repeated per row.
  const sameReason = shown.length > 1 && reasons.every((r) => r === reasons[0]) ? reasons[0] : null;
  // Likewise the weakest chapter: when every row names the same one at the same score, say it once.
  const weakest = shown.map((r) => weakestTopic(r));
  const w0 = weakest[0];
  const sameWeakest =
    shown.length > 1 && w0 && weakest.every((w) => w && w.topic.topic === w0.topic.topic && pct0(w.topic.mastery) === pct0(w0.topic.mastery))
      ? w0
      : null;
  const compact = !!sameReason && !!sameWeakest;
  const columns = compact ? COMPACT_COLS : COLS;
  const baseDescription =
    shown.length === 0
      ? "At risk with no action yet, then slipping, then 2 or more chapters below 40%."
      : sameReason
        ? `${shown.length === flagged.length ? "Everyone listed" : `The first ${shown.length} by priority`}: ${sameReason.charAt(0).toLowerCase()}${sameReason.slice(1)}.`
        : "At risk with no action yet comes first, then slipping, then 2 or more chapters below 40%.";
  const description = sameWeakest
    ? `${baseDescription} Weakest chapter for each: ${sameWeakest.topic.topic} (${pct0(sameWeakest.topic.mastery)}).`
    : baseDescription;

  return (
    <Panel
      id="act-first"
      titleId="act-first-title"
      icon={Target}
      tone="plan"
      title="Act On First"
      description={description}
      action={
        flagged.length > MAX_ITEMS ? (
          <button type="button" onClick={onShowAll} className={cn(link, "inline-flex min-h-11 items-center min-[701px]:min-h-0")}>
            View all {flagged.length} flagged
          </button>
        ) : null
      }
      flush
      className="scroll-mt-4"
    >
      {summary.graded === 0 ? (
        <EmptyState
          className="px-4 pb-4"
          title="Nothing graded yet."
          body={
            waiting
              ? `${waiting} ${waiting === 1 ? "sheet is" : "sheets are"} ${summary.held ? "held for review" : "not graded yet"}. Students appear here once a sheet is marked.`
              : "Students appear here once their answer sheet is marked on Intake."
          }
          action={
            firstHeldId !== null ? (
              <Link href={reportHref(staff, firstHeldId)} className={btn.secondary}>
                Open the held sheet
              </Link>
            ) : (
              <Link href={staff.intake()} className={btn.secondary}>
                Go to Intake
              </Link>
            )
          }
        />
      ) : shown.length === 0 ? (
        <EmptyState
          className="px-4 pb-4"
          title="Nobody needs a first look in this batch and test."
          body="No student is at risk, slipping, or below 40% in 2 or more chapters without an action logged."
        />
      ) : (
        <>
          <div
            aria-hidden
            className={cn(columns, "hidden bg-table-head px-4 py-2 text-xs font-bold text-table-head-foreground")}
          >
            <span>Student</span>
            <span className="text-right">Score</span>
            <span>Change</span>
            {compact ? null : <span>{sameReason ? "Weakest chapter" : "Why first"}</span>}
            <span className="sr-only">Action</span>
          </div>
          <ol className="border-t border-border-soft min-[701px]:border-t-0" aria-labelledby="act-first-title">
            {shown.map((row, i) => {
              const latest = row.latest;
              return (
                <li
                  key={rowKey(row)}
                  className={cn(
                    columns,
                    "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 border-b border-border-soft px-4 py-2.5 last:border-b-0",
                  )}
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={(e) => onOpen(row, e.currentTarget)}
                      className={cn(nameLink, "inline-flex min-h-11 max-w-full items-center text-left text-sm min-[701px]:min-h-0")}
                      title={row.student_name}
                    >
                      <span className="line-clamp-2 min-w-0 break-words">{row.student_name}</span>
                    </button>
                    <p className="truncate font-mono text-xs text-fg-muted" title={row.student_ref}>{row.student_ref}</p>
                  </div>
                  {latest ? (
                    <p className="whitespace-nowrap text-right tabular-nums">
                      <span className="block text-sm font-semibold text-heading">
                        {fmtMarks(latest.score)}
                        <span className="font-normal text-fg-muted">/{fmtMarks(latest.total_marks)}</span>
                      </span>
                      <span className="block text-xs text-fg-muted">{pct0(latest.pct)}</span>
                    </p>
                  ) : (
                    <span />
                  )}
                  <div className="order-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 self-center min-[701px]:order-none" title={trendTitle(row)}>
                    {row.spark.length >= 3 && latest ? (
                      <Sparkline values={row.spark.map((p) => p.pct)} lastColor={URGENCY_COLOR[latest.urgency]} width={48} height={20} />
                    ) : null}
                    <DeltaChip delta={row.delta_pct} trend={row.trend} />
                  </div>
                  {compact ? null : <div className="order-1 col-span-2 min-w-0 min-[701px]:order-none min-[701px]:col-span-1">
                    {sameReason ? null : <p className="text-dense text-fg">{reasons[i]}</p>}
                    {sameWeakest ? null : <Weakest row={row} lead={!!sameReason} />}
                  </div>}
                  <div className="order-3 justify-self-end pt-1 min-[701px]:order-none min-[701px]:w-full min-[701px]:pt-0">
                    <button
                      type="button"
                      onClick={() => onLog(row)}
                      className={cn(btn.secondary, "min-[701px]:w-full")}
                      aria-label={`Log an action for ${row.student_name}`}
                    >
                      Log action
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </Panel>
  );
}
