"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { CircleCheck, Info, ListTodo, TrendingUp, TriangleAlert, type LucideIcon } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { btn, link, nameLink, type Tone } from "@/components/ui/styles";
import { Tag } from "@/components/ui/tag";
import { pct1 } from "@/lib/format";
import type { OwnerAtRiskStudent, OwnerRelease, OwnerSignal, OwnerSignalSeverity } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt } from "./format";
import { ageText, ChangeText, clockText, dayText, Disclosure, plain } from "./owner-ui";
import type { OwnerTab } from "./owner-tabs";

type DetailTarget = OwnerTab | "cost" | "interventions";

/** Severity is carried by a tag with a state icon (never by colour alone, never by a side stripe). */
const SEVERITY: Record<OwnerSignalSeverity, { label: string; tone: Tone; icon: LucideIcon }> = {
  act: { label: "Act now", tone: "bad", icon: TriangleAlert },
  check: { label: "Check", tone: "warn", icon: TriangleAlert },
  good: { label: "Good news", tone: "ok", icon: TrendingUp },
  info: { label: "For info", tone: "neutral", icon: Info },
};
/** Signals whose call to action switches a tab on this page instead of leaving it. */
const TAB_CTA: Record<string, { tab: DetailTarget; label: string }> = {
  progress: { tab: "progress", label: "See progress" },
  under_attempting: { tab: "behaviour", label: "See exam behaviour" },
  over_attempting: { tab: "behaviour", label: "See exam behaviour" },
  cost: { tab: "cost", label: "See cost" },
  interventions: { tab: "interventions", label: "Show interventions" },
};

export interface AttentionHandle {
  /** Reveal, expand and scroll to a signal row (used by the summary band). */
  open: (key: string) => void;
}

/** Keep the payload's priority order, with three decisions before the disclosure. */
function split(signals: OwnerSignal[]): { visible: OwnerSignal[]; rest: OwnerSignal[] } {
  return { visible: signals.slice(0, 3), rest: signals.slice(3) };
}

function rowId(key: string) {
  return `attention-${key.replace(/[^a-z0-9_-]/gi, "-")}`;
}

/** "Last action 6 Nov" for a student whose only actions predate their latest test. */
function LastAction({ at }: { at: string | null }) {
  if (!at) return null;
  return (
    <span className="whitespace-nowrap text-xs text-fg-muted" title="Their most recent logged action is older than their latest test">
      last action {dayText(at)}
    </span>
  );
}

function AtRiskTable({ students, signal }: { students: OwnerAtRiskStudent[]; signal: OwnerSignal }) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  const pending = students.filter((s) => !s.actioned);
  const rows = all ? pending : pending.slice(0, 5);
  const actioned = students.filter((s) => s.actioned).length;
  const columns: DataTableColumn<OwnerAtRiskStudent>[] = [
    { key: "student", header: "Student", cell: (s) => <div className="min-w-0"><span>{s.student_name}</span>{s.last_action_at ? <span className="ml-2 font-normal"><LastAction at={s.last_action_at} /></span> : null}</div> },
    { key: "batch", header: "Batch", cell: (s) => s.batch_name },
    { key: "latest", header: "Latest", align: "right", cell: (s) => <span title={pct1(s.pct) + ", " + s.test_name}>{fmt(s.pct, 0)}%</span> },
    { key: "change", header: "Change", align: "right", cell: (s) => <ChangeText value={s.change} suffix="" /> },
    { key: "weakest", header: "Weakest chapter, latest test", cell: (s) => s.weakest_topic ? <span>{s.weakest_topic} <span className="text-fg-muted">{s.weakest_mastery === null ? "" : fmt(s.weakest_mastery, 0) + "%"}</span></span> : "—" },
    { key: "report", header: "Action", stackFull: true, cell: (s) => <Link href={staff.report(s.submission_id)} className={cn(link, "inline-flex min-h-11 items-center sm:min-h-0")} aria-label={"Open " + s.student_name + "'s report"}>Open report</Link> },
  ];
  const id = rowId(signal.key) + "-students";
  return (
    <div className="min-w-0 space-y-3">
      <div id={id}><DataTable columns={columns} rows={rows} rowKey={(s) => s.submission_id} caption="At-risk students with no action yet since their latest test" /></div>
      {pending.length > 5 ? <Disclosure open={all} onToggle={() => setAll((v) => !v)} controls={id}>{all ? "Show fewer" : "View all " + pending.length + " students"}</Disclosure> : null}
      <Notice>
        Open the report and choose Log intervention, or log it from Students. A student leaves this list once an intervention is logged.
        {signal.href ? <><Link href={signal.href} className={cn(link, "ml-1")}>All at-risk students</Link>{actioned ? ` (includes ${actioned} with an intervention)` : ""}</> : null}
      </Notice>
    </div>
  );
}

function ReleaseList({ release }: { release: OwnerRelease }) {
  const staff = useStaffRoutes();
  const rows = release.by_batch.filter((b) => b.awaiting > 0);
  return (
    <ul className="text-dense">
      {rows.map((b) => (
        <li
          key={b.batch_id}
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border-soft py-2 last:border-b-0"
        >
          <Link href={`${staff.intake({ status: "COMPLETED", batch_id: b.batch_id })}#queue-completed`} className={cn(nameLink, "inline-flex min-h-11 items-center sm:min-h-0")} aria-label={`Release ${b.batch_name}'s reports in Intake & review`}>
            {b.batch_name}
          </Link>
          <span className="min-w-0 flex-1 text-fg-muted">{b.lead ?? "No faculty lead set"}</span>
          <span className="tabular-nums text-fg">
            <span className="font-medium">{b.awaiting}</span> awaiting{" "}
            <span className={cn("text-xs", (b.oldest_days ?? 0) >= 2 ? "text-warning" : "text-fg-muted")}>
              (oldest {ageText(b.oldest_days, true)})
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function ItemsList({ signal }: { signal: OwnerSignal }) {
  return (
    <ul className="text-dense">
      {signal.items.map((item, i) => (
        <li
          key={`${item.label}-${i}`}
          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-border-soft py-2 last:border-b-0"
        >
          {item.href ? (
            <Link href={item.href} className={cn(nameLink, "inline-flex min-h-11 items-center sm:min-h-0")}>
              {plain(item.label)}
            </Link>
          ) : (
            <span className="font-medium text-heading">{plain(item.label)}</span>
          )}
          {item.detail ? <span className="min-w-0 flex-1 text-xs text-fg-muted">{plain(item.detail)}</span> : null}
          {item.value ? <span className="tabular-nums text-fg">{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function SignalRow({
  signal,
  expanded,
  onToggle,
  atRisk,
  release,
  onOpenTab,
  rank,
}: {
  signal: OwnerSignal;
  expanded: boolean;
  onToggle: () => void;
  atRisk: OwnerAtRiskStudent[];
  release: OwnerRelease | null;
  onOpenTab: (tab: DetailTarget) => void;
  rank: number;
}) {
  const staff = useStaffRoutes();
  const sev = SEVERITY[signal.severity] ?? SEVERITY.info;
  const id = rowId(signal.key);
  const hrefTarget = signal.href?.match(/[?&]tab=(cost|interventions)(?:[&#]|$)/)?.[1];
  const tabCta = TAB_CTA[signal.key] ?? (hrefTarget === "cost" ? TAB_CTA.cost : hrefTarget === "interventions" ? TAB_CTA.interventions : null);

  let body: ReactNode = null;
  let expandLabel: string | null = null;
  if (signal.key === "at_risk_unactioned" && atRisk.some((s) => !s.actioned)) {
    const n = atRisk.filter((s) => !s.actioned).length;
    expandLabel = `Show ${n} student${n === 1 ? "" : "s"}`;
    body = <AtRiskTable students={atRisk} signal={signal} />;
  } else if (signal.key === "release_backlog" && release && release.by_batch.some((b) => b.awaiting > 0)) {
    expandLabel = "Show by batch";
    body = <ReleaseList release={release} />;
  } else if (!tabCta && signal.items.length > 1) {
    expandLabel = `Show ${signal.items.length}`;
    body = <ItemsList signal={signal} />;
  }

  let cta: ReactNode = null;
  if (expandLabel) {
    cta = (
      <Disclosure open={expanded} onToggle={onToggle} controls={`${id}-detail`}>
        {expanded ? "Hide" : expandLabel}
      </Disclosure>
    );
  } else if (tabCta) {
    cta = (
      <button type="button" onClick={() => onOpenTab(tabCta.tab)} className={cn(btn.quiet, "-ml-3")}>
        {signal.cta ?? tabCta.label}
      </button>
    );
  } else if (signal.href) {
    cta = (
      <Link href={signal.href} className={cn(btn.quiet, "-ml-3")}>
        {signal.cta ?? "Open"}
      </Link>
    );
  }

  // Releasing happens in Intake & review, so the backlog row always offers that route too.
  const releaseCta = signal.key === "release_backlog" ? (
    <Link href={`${staff.intake({ status: "COMPLETED" })}#queue-completed`} className={cn(btn.quiet, !cta && "-ml-3")}>
      Open ready-to-release in Intake &amp; review
    </Link>
  ) : null;

  return (
    <li id={id} className="border-t border-border-soft first:border-t-0">
      <div className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 px-3 py-3">
        <span aria-hidden className="flex size-6 items-center justify-center rounded-full bg-plan-rank text-xs font-bold text-plan-rank-foreground">{rank}</span>
        <div className="min-w-0">
          <Tag tone={sev.tone} icon={sev.icon}>
            {sev.label}
          </Tag>
          <p className="mt-1 text-dense font-semibold text-heading">{plain(signal.title)}</p>
          {signal.detail ? <p className="mt-0.5 text-xs text-fg-muted">{plain(signal.detail)}</p> : null}
        </div>
        {cta || releaseCta ? <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-4 [&>a]:h-auto [&>a]:min-h-11 [&>a]:whitespace-nowrap [&>a]:text-left [&>a]:text-xs [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-nowrap [&>button]:text-left [&>button]:text-xs">{cta}{releaseCta}</div> : null}
      </div>
      {expandLabel ? (
        <div id={`${id}-detail`} hidden={!expanded} className="min-w-0 overflow-x-auto px-3 pb-3">
          {expanded ? body : null}
        </div>
      ) : null}
    </li>
  );
}

/**
 * "Needs your attention": the deterministic signals from the owner payload, most urgent first.
 * Each row says what happened (title), where (detail) and offers one next step.
 */
export const AttentionList = forwardRef<
  AttentionHandle,
  {
    signals: OwnerSignal[];
    atRisk: OwnerAtRiskStudent[];
    release: OwnerRelease | null;
    generatedAt: string;
    onOpenTab: (tab: DetailTarget) => void;
    className?: string;
  }
>(function AttentionList({ signals, atRisk, release, generatedAt, onOpenTab, className }, ref) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const listId = "owner-attention-list";
  const announce = useRef<HTMLSpanElement>(null);

  const { visible, rest } = split(signals);
  // The extra rows appear after the visible ones (next to the button), never in between.
  const shown = showAll ? [...visible, ...rest] : visible;
  const urgent = signals.filter((s) => s.severity === "act").length;

  function toggleAll() {
    const next = !showAll;
    setShowAll(next);
    if (announce.current) announce.current.textContent = next ? `${rest.length} more shown` : `${rest.length} hidden`;
    if (next && rest[0]) {
      const key = rest[0].key;
      window.requestAnimationFrame(() => {
        document.getElementById(rowId(key))?.querySelector<HTMLElement>("button, a")?.focus({ preventScroll: false });
      });
    }
  }

  useImperativeHandle(ref, () => ({
    open(key: string) {
      if (!signals.some((s) => s.key === key)) return;
      if (!visible.some((s) => s.key === key)) setShowAll(true);
      setExpanded(key);
      window.requestAnimationFrame(() => {
        const el = document.getElementById(rowId(key));
        if (!el) return;
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        el.querySelector<HTMLElement>("button, a")?.focus({ preventScroll: true });
      });
    },
  }));

  return (
    <Panel
      id="owner-attention"
      titleId="owner-attention-title"
      title="Needs your decision"
      icon={ListTodo}
      tone="plan"
      description={
        signals.length === 0
          ? `Checked ${clockText(generatedAt)} · Updated on every refresh`
          : `${signals.length} item${signals.length === 1 ? "" : "s"}, most urgent first${urgent ? `; ${urgent} to act on now` : ""} · Checked ${clockText(generatedAt)}`
      }
      flush
      className={className}
    >
      {signals.length === 0 ? (
        <p className="flex items-center gap-2 border-t border-border-soft px-4 py-4 text-sm text-fg">
          <CircleCheck className="size-4 shrink-0 text-success" strokeWidth={1.75} aria-hidden />
          Nothing needs your attention right now. Checked {clockText(generatedAt)}.
        </p>
      ) : (
        <>
          <ul id={listId} className="border-t border-border-soft">
            {shown.map((s, i) => (
              <SignalRow
                key={s.key}
                signal={s}
                expanded={expanded === s.key}
                onToggle={() => setExpanded((k) => (k === s.key ? null : s.key))}
                atRisk={atRisk}
                release={release}
                onOpenTab={onOpenTab}
                rank={i + 1}
              />
            ))}
          </ul>
          {rest.length ? (
            <div className="border-t border-border-soft px-4 py-1">
              <button
                type="button"
                aria-expanded={showAll}
                aria-controls={listId}
                onClick={toggleAll}
                className={cn(btn.quiet, "-ml-3")}
              >
                {showAll ? "Show fewer" : `Show all (${signals.length})`}
              </button>
              <span ref={announce} aria-live="polite" className="sr-only" />
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
});
