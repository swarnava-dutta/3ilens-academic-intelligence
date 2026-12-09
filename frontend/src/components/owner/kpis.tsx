"use client";

import type { MouseEvent, ReactNode } from "react";
import { ChevronRight, CircleGauge, GraduationCap, HandHeart, Send, TriangleAlert } from "lucide-react";
import { shareOf } from "@/components/cohort/format";
import { KpiBand, type KpiItem } from "@/components/ui/kpi-band";
import type { OwnerDashboard, Urgency } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt } from "./format";
import { clockText, periodText, signed1 } from "./owner-ui";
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

/**
 * The owner summary band: students at risk (the lead), average score, reports awaiting release and
 * students graded, with one line of basis. Every count is of students by their latest test.
 */
export function OwnerKpis({
  data,
  onJump,
  canJump,
}: {
  data: OwnerDashboard;
  onJump: (signalKey: string) => void;
  canJump: (signalKey: string) => boolean;
}) {
  const t = data.totals;
  const graded = t.students_graded ?? (data.urgency_counts ? sumCounts(data.urgency_counts) : 0);
  const counts = data.urgency_counts ?? { on_track: 0, needs_attention: 0, at_risk: 0 };
  const progress = data.progress ?? null;
  const release = data.release ?? null;
  const held = data.held_sheets?.length ?? t.human_review ?? 0;
  const anchor = (key: string) => (canJump(key) ? `${ATTENTION_HASH}${key}` : "#owner-batches");

  const lead: KpiItem = {
    label: "Students at risk",
    icon: TriangleAlert,
    value: counts.at_risk,
    unit: `/${graded}`,
    href: anchor("at_risk_unactioned"),
    // Who has no action yet is the attention list's first row, so the band does not repeat it.
    change: counts.needs_attention > 0 ? { text: `${counts.needs_attention} more need attention`, tone: "warn" } : undefined,
  };

  const avgChange: KpiItem["change"] =
    progress && progress.students > 0 && progress.mean_change !== null
      ? {
          text: `${signed1(progress.mean_change)} pts for ${progress.students} re-tested`,
          // Same rule as Students and Cohort: 5 points either way is a change, anything less is steady.
          tone: progress.mean_change >= 5 ? "ok" : progress.mean_change <= -5 ? "bad" : "neutral",
        }
      : progress && progress.not_comparable
        ? { text: "Re-tests not comparable yet", tone: "neutral" }
        : progress
          ? { text: "No repeat test yet", tone: "neutral" }
          : undefined;

  const items: KpiItem[] = [
    {
      label: "Observed score",
      icon: CircleGauge,
      value: fmt(t.average_pct, 0),
      unit: "%",
      href: "#owner-batches",
      change: avgChange,
      caption: (
        <>
          <span className="block">Graded answer records · NEET</span>
          {avgChange ? (
            <span className={cn("block", avgChange.tone === "ok" ? "text-ok-600" : avgChange.tone === "bad" ? "text-bad-700" : "text-fg-muted")}>
              {avgChange.text}
            </span>
          ) : null}
        </>
      ),
      captionTone: "neutral",
    },
    release
      ? {
          label: "Awaiting release",
          icon: Send,
          value: release.students_awaiting,
          unit: `/${release.students_graded}`,
          href: release.students_awaiting > 0 ? anchor("release_backlog") : "#owner-batches",
          // How long the oldest has waited is in the attention list and the batches table.
          change: release.students_awaiting > 0 ? undefined : { text: "Every student has their latest report", tone: "ok" },
        }
      : {
          label: "Released reports",
          icon: Send,
          value: t.released,
          unit: `/${t.completed}`,
          href: "#owner-batches",
        },
    {
      label: "Roster in scope",
      icon: GraduationCap,
      value: (
        <>
          <span className="block">{t.students}</span>
          <span className="block whitespace-normal text-xs font-normal tracking-normal text-fg-muted">{graded} graded</span>
        </>
      ),
      href: "#owner-batches",
      change: held
        ? { text: `${held} sheet${held === 1 ? "" : "s"} held for review`, tone: "warn" }
        : t.failed
          ? { text: `${t.failed} sheet${t.failed === 1 ? "" : "s"} failed`, tone: "bad" }
          : t.processing
            ? { text: `${t.processing} sheet${t.processing === 1 ? "" : "s"} processing`, tone: "neutral" }
            : undefined,
    },
    {
      label: "Intervention backlog",
      icon: HandHeart,
      value: data.interventions?.pending ?? 0,
      caption: "Logged actions awaiting a later test",
      href: "?tab=interventions",
    },
  ];

  const tests = typeof t.tests === "number" && t.tests > 0 ? t.tests : null;
  const period = periodText(data.period?.first, data.period?.last);
  const basis = [
    `${t.completed} graded sheet${t.completed === 1 ? "" : "s"}` + (tests !== null ? ` from ${tests} test${tests === 1 ? "" : "s"}` : ""),
    period,
    "latest test per student · roster from graded sheets, no class register",
    `updated ${clockText(data.generated_at)}`,
  ]
    .filter(Boolean)
    .join(" · ");

  function onClickCapture(e: MouseEvent<HTMLDivElement>) {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
    const href = a?.getAttribute("href") ?? "";
    if (!href.startsWith(ATTENTION_HASH)) return;
    e.preventDefault();
    onJump(href.slice(ATTENTION_HASH.length));
  }

  return (
    <div onClickCapture={onClickCapture}>
      <KpiBand
        label="Dashboard summary"
        intro={{ title: "Institute summary", description: "Scoped institute workflow" }}
        lead={lead}
        items={items}
        basis={basis.charAt(0).toUpperCase() + basis.slice(1) + "."}
      />
    </div>
  );
}

function sumCounts(c: { on_track: number; needs_attention: number; at_risk: number }): number {
  return c.on_track + c.needs_attention + c.at_risk;
}

const ORDER: Urgency[] = ["at_risk", "needs_attention", "on_track"];
const FILLS: Record<Urgency, string> = {
  at_risk: "bg-bad-600",
  needs_attention: "bg-warn-500",
  on_track: "bg-ok-600",
};

/** Stacked urgency bar (at risk -> on track) with a text equivalent for screen readers. */
export function UrgencyBar({
  counts,
  className,
  decorative = false,
}: {
  counts: { on_track: number; needs_attention: number; at_risk: number };
  className?: string;
  /** Hide from assistive tech when nearby text already says the same (e.g. inside a button). */
  decorative?: boolean;
}) {
  const total = counts.on_track + counts.needs_attention + counts.at_risk;
  const text = `${counts.at_risk} at risk, ${counts.needs_attention} need attention, ${counts.on_track} on track`;
  return (
    <span
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : text}
      aria-hidden={decorative || undefined}
      title={text}
      className={cn("flex w-full gap-0.5 overflow-hidden rounded-tag bg-line-soft", className)}
    >
      {total > 0
        ? ORDER.filter((u) => counts[u] > 0).map((u) => (
            <span key={u} className={cn("h-full", FILLS[u])} style={{ width: `${shareOf(counts[u], total) ?? 0}%` }} />
          ))
        : null}
    </span>
  );
}
