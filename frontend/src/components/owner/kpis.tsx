"use client";

import type { MouseEvent, ReactNode } from "react";
import { ChevronRight, CircleGauge, GraduationCap, HandHeart, Send, TriangleAlert } from "lucide-react";
import { useStaffRoutes } from "@/components/shell/staff-area";
import { KpiBand, type KpiItem } from "@/components/ui/kpi-band";
import type { OwnerDashboard } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt } from "./format";
import { clockText, periodText } from "./owner-ui";
import { focusRing } from "./states";

/**
 * One figure inside a panel: a small label, the number in the figure size, an optional line under
 * it. No box. With `onClick` it renders as a button (same look) that jumps to the matching detail.
 */
export function Figure({
  label,
  value,
  hint,
  tone = "default",
  className,
  title,
  onClick,
  actionLabel,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "amber" | "rose";
  className?: string;
  /** Tooltip on the figure. */
  title?: string;
  onClick?: () => void;
  /** Visually hidden text appended to a clickable figure, e.g. "Show the at-risk students". */
  actionLabel?: string;
}) {
  const valueCls = cn(
    "mt-1 block text-figure tabular-nums text-heading",
    tone === "amber" && "text-warn-700",
    tone === "rose" && "text-bad-600",
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        className={cn(
          "-m-2 flex min-w-0 flex-col items-stretch rounded-control p-2 text-left transition-colors duration-150 ease-out hover:bg-canvas",
          focusRing,
          className,
        )}
      >
        <span className="flex items-center justify-between gap-2 text-xs text-fg-muted">
          {label}
          <ChevronRight className="size-4 text-primary" strokeWidth={1.75} aria-hidden />
        </span>
        <span className={valueCls}>{value}</span>
        {hint ? <span className="mt-0.5 block text-xs text-fg-muted">{hint}</span> : null}
        {actionLabel ? <span className="sr-only">. {actionLabel}</span> : null}
      </button>
    );
  }
  return (
    <div className={cn("min-w-0", className)} title={title}>
      <p className="text-xs text-fg-muted">{label}</p>
      <p className={valueCls}>{value}</p>
      {hint ? <div className="mt-0.5 text-xs text-fg-muted">{hint}</div> : null}
    </div>
  );
}

/** Row of unboxed figures (add grid-cols-* at the call site). */
export const stripCls = "grid gap-3 [&>div]:rounded-control [&>div]:border [&>div]:border-border [&>div]:bg-kpi [&>div]:p-3";

/** "#attention-<key>" anchors in the band open the matching attention row instead of only scrolling. */
const ATTENTION_HASH = "#attention-";

/** Monthly review, scoped to the selected branch's batches. */
export function OwnerKpis({
  data, onJump, canJump,
}: {
  data: OwnerDashboard;
  onJump: (signalKey: string) => void;
  canJump: (signalKey: string) => boolean;
}) {
  const staff = useStaffRoutes();
  const t = data.totals;
  const graded = t.students_graded ?? sumCounts(data.urgency_counts);
  const atRisk = data.urgency_counts?.at_risk ?? 0;
  const noAction = data.at_risk_students?.filter((s) => !s.actioned).length ?? 0;
  const delivery = data.delivery;
  const faculty = data.faculty_perf ?? [];
  const anchor = (key: string) => canJump(key) ? `${ATTENTION_HASH}${key}` : "#owner-details";
  const lead: KpiItem = {
    label: "Students at risk", icon: TriangleAlert, value: atRisk, unit: `/${graded}`,
    href: anchor("at_risk_unactioned"),
    change: { text: `${noAction} with no action yet`, tone: noAction > 0 ? "warn" : "neutral" },
  };
  const items: KpiItem[] = [
    { label: "Reports delivered", icon: Send, value: delivery?.reports_delivered ?? 0,
      unit: `of ${(delivery?.reports_delivered ?? 0) + (delivery?.reports_pending ?? 0)}`,
      caption: `${delivery?.students_with_report ?? 0} of ${delivery?.students_total ?? t.students} students with a report`,
      href: anchor("release_backlog") },
    { label: "Faculty active", icon: GraduationCap, value: faculty.filter((f) => f.last_active !== null).length,
      caption: `of ${faculty.length} in scope · recorded activity`, href: `${staff.owner}/faculty${data.scope_branch_id === null ? "" : `?branch_id=${data.scope_branch_id}`}` },
    { label: "Observed score", icon: CircleGauge, value: fmt(t.average_pct), unit: t.average_pct === null ? undefined : "%",
      caption: "Latest graded test per student", href: "#owner-details" },
    { label: "Interventions", icon: HandHeart, value: data.interventions?.records ?? 0,
      caption: "Review effectiveness and follow-through",
      href: `${staff.owner}?tab=interventions${data.scope_branch_id === null ? "" : `&branch_id=${data.scope_branch_id}`}#interventions` },
  ];
  function onClickCapture(e: MouseEvent<HTMLDivElement>) {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
    const href = a?.getAttribute("href") ?? "";
    if (!href.startsWith(ATTENTION_HASH)) return;
    e.preventDefault();
    onJump(href.slice(ATTENTION_HASH.length));
  }
  return (
    <div onClickCapture={onClickCapture}>
      <KpiBand label="Director's monthly review" lead={lead} items={items}
        basis={`${t.completed} graded sheets · ${periodText(data.period?.first, data.period?.last) ?? "No graded period yet"} · updated ${clockText(data.generated_at)}`} />
    </div>
  );
}

function sumCounts(c: { on_track: number; needs_attention: number; at_risk: number }): number {
  return c.on_track + c.needs_attention + c.at_risk;
}
