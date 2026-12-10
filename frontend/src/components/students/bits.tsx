import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { OutcomeStatus, RosterRow, Trend, Urgency } from "@/lib/types";
import { btn, tag } from "@/components/ui/styles";
import { cn } from "@/lib/utils";
import { fmtDelta, fmtDay, OUTCOME_LABELS, OUTCOME_STYLES, TREND_TEXT, URGENCY_DOT } from "./format";
import { URGENCY_LABELS } from "@/components/shared/urgency-badge";

/** Small square urgency marker for legends; the label goes to screen readers. */
export function UrgencyDot({ urgency, className }: { urgency: Urgency; className?: string }) {
  return (
    <span className={cn("inline-flex items-center", className)}>
      <span aria-hidden className={cn("size-2.5 shrink-0 rounded-[2px] [print-color-adjust:exact]", URGENCY_DOT[urgency])} />
      <span className="sr-only">{URGENCY_LABELS[urgency]}</span>
    </span>
  );
}

const ARROW: Record<Trend, typeof ArrowRight> = { improving: ArrowUpRight, slipping: ArrowDownRight, steady: ArrowRight };
const WORD: Record<Trend, string> = { improving: "up", slipping: "down", steady: "steady," };

/** "+8.3" / "−7.2" / "+1.2" with an arrow icon: colour is always paired with the arrow and the sign.
 * A change against a different kind of test (trend null, delta set) is grey with no arrow. */
export function DeltaChip({
  delta,
  trend,
  title,
  className,
}: {
  delta: number | null;
  trend: Trend | null;
  title?: string;
  className?: string;
}) {
  if (delta !== null && trend === null) {
    return (
      <span
        title={title}
        className={cn("inline-flex items-center whitespace-nowrap text-xs tabular-nums text-fg-muted", className)}
      >
        <span aria-hidden>{fmtDelta(delta)} other test</span>
        <span className="sr-only">
          {fmtDelta(delta).replace("−", "minus ")} points against a different kind of test, not counted as a trend
        </span>
      </span>
    );
  }
  if (delta === null || trend === null) {
    return (
      <span className={cn("whitespace-nowrap text-xs text-fg-muted", className)} title={title}>
        First paper
      </span>
    );
  }
  const Arrow = ARROW[trend];
  return (
    <span
      title={title}
      className={cn("inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-medium tabular-nums", TREND_TEXT[trend], className)}
    >
      <Arrow className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      <span aria-hidden>{fmtDelta(delta)}</span>
      <span className="sr-only">
        {WORD[trend]} {Math.abs(delta).toFixed(1)} points vs the previous paper
      </span>
    </span>
  );
}

/** "Improved +16.7" / "Pending" / "No change" / "Declined −6.0". */
export function OutcomeChip({ status, change, className }: { status: OutcomeStatus; change: number | null; className?: string }) {
  const showChange = change !== null && (status === "improved" || status === "declined");
  return (
    <span className={cn(tag(), "tabular-nums", OUTCOME_STYLES[status], className)}>
      {OUTCOME_LABELS[status]}
      {showChange ? ` ${fmtDelta(change)}` : ""}
    </span>
  );
}

/** The roster's Action cell: the last action since the latest paper, else "None yet". Warn text only
 * for an at-risk student with nothing logged (the rows Act on first is about); an older action is
 * shown as quiet context. */
export function ActionStatus({
  row,
  onLog,
  compact = false,
}: {
  row: RosterRow;
  onLog?: () => void;
  compact?: boolean;
}) {
  const last = row.actions.last;
  if (row.actions.since_latest > 0 && last) {
    return (
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-dense text-fg">
        <span className="min-w-0 truncate" title={`${last.topic}, ${fmtDay(last.applied_at)}, by ${last.applied_by}`}>
          {last.topic}, {fmtDay(last.applied_at)}
        </span>
        <OutcomeChip status={last.outcome_status} change={last.mastery_change} />
      </span>
    );
  }
  if (!row.latest) return <span className="text-fg-muted">—</span>;
  if (row.latest.urgency === "on_track") {
    return <span className="text-dense text-fg-muted">{compact ? "On track, no action needed" : "Not needed"}</span>;
  }
  const urgent = row.latest.urgency === "at_risk";
  const older = row.actions.count > 0 && last ? `Earlier: ${last.topic}, ${fmtDay(last.applied_at)}` : null;
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={cn("text-dense", urgent ? "font-medium text-warn-700" : "text-fg-muted")}
          title={`No action logged since the latest paper (uploaded ${fmtDay(row.latest.date)})`}
        >
          {compact ? "No action since latest paper" : "None yet"}
        </span>
        {onLog ? (
          <button
            type="button"
            onClick={onLog}
            className={cn(btn.secondary, "h-11 px-2.5 text-xs lg:h-8")}
            aria-label={`Log intervention for ${row.student_name}`}
          >
            Log intervention
          </button>
        ) : null}
      </span>
      {older ? <span className="text-xs text-fg-muted">{older}</span> : null}
    </span>
  );
}

/** Which group gets the inline tag: only the minority of real vs demo records is tagged (the
 * summary basis already says how many are demo). */
export type DemoTag = "demo" | "real" | null;

export function demoTagFor(demoStudents: number, realStudents: number): DemoTag {
  if (demoStudents === 0 || realStudents === 0) return null;
  return realStudents <= demoStudents ? "real" : "demo";
}

/** Inline tags after the name: "demo" or "real sheet" (the minority only) and "Check name" (a name
 * taken from the file name). */
export function NameTags({ row, tag: which, fileName }: { row: RosterRow; tag: DemoTag; fileName: boolean }) {
  const demo = which === "demo" && row.is_demo;
  const real = which === "real" && !row.is_demo;
  if (!demo && !real && !fileName) return null;
  return (
    <>
      {demo ? (
        <span className={cn(tag("neutral"), "ml-1.5 shrink-0")} title="Synthetic demo record">
          Demo
        </span>
      ) : null}
      {real ? (
        <span
          className={cn(tag("accent"), "ml-1.5 shrink-0")}
          title="A real uploaded sheet (the other students here are synthetic demo records)"
        >
          Real sheet
        </span>
      ) : null}
      {fileName ? (
        <span
          className={cn(tag("warn"), "ml-1.5 shrink-0")}
          title="The name was taken from the uploaded file name. Fix it on the report."
        >
          Check name
        </span>
      ) : null}
    </>
  );
}
