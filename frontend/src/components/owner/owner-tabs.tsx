"use client";

import { forwardRef, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { BookOpen, ChartNoAxesCombined, Coins, FlaskConical, GraduationCap, HandHeart, ListChecks, type LucideIcon } from "lucide-react";
import type { OwnerDashboard } from "@/lib/types";
import { tab as tabCls, tabList } from "@/components/ui/styles";
import { Panel } from "@/components/ui/panel";
import { TabLabel } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { CostPanel } from "./cost-panel";
import { EffectivenessCard } from "./effectiveness-card";
import { ExamBehaviourPanel } from "./exam-behaviour-panel";
import { FacultyTable } from "./faculty-table";
import { ProgressPanel } from "./progress-panel";
import { TopicsPanel } from "./topics-panel";
import { WhatIfSimulator } from "./what-if";

export type OwnerTab = "progress" | "topics" | "behaviour" | "faculty" | "interventions" | "whatif" | "cost";

const OWNER_TABS: { id: OwnerTab; label: string; icon: LucideIcon }[] = [
  { id: "progress", label: "Progress", icon: ChartNoAxesCombined },
  { id: "topics", label: "Chapters", icon: BookOpen },
  { id: "behaviour", label: "Exam Behaviour", icon: ListChecks },
  { id: "faculty", label: "Faculty", icon: GraduationCap },
  { id: "interventions", label: "Interventions", icon: HandHeart },
  { id: "whatif", label: "What-if", icon: FlaskConical },
  { id: "cost", label: "Cost & Usage", icon: Coins },
];

export function parseOwnerTab(value: string | null | undefined, fallback: OwnerTab = "progress"): OwnerTab {
  return OWNER_TABS.some((t) => t.id === value) ? (value as OwnerTab) : fallback;
}

/** Tabs that fetch their own endpoint: kept mounted (hidden) once opened, so they load once. */
const KEEP_ALIVE: OwnerTab[] = ["interventions", "whatif"];

export interface OwnerTabsHandle {
  /** Scroll the tab list into view and focus a tab (the selected one by default). */
  focus: (target?: OwnerTab) => void;
}

/**
 * Detail tabs under the batches (APG tab pattern: arrows, Home / End, roving tabindex). Only the
 * active panel renders; Interventions and What-if load on first open and then stay mounted.
 */
export const OwnerTabs = forwardRef<
  OwnerTabsHandle,
  { data: OwnerDashboard; ids: OwnerTab[]; institutionId: number | null; tab: OwnerTab; onTab: (tab: OwnerTab) => void; overview?: ReactNode; side?: ReactNode }
>(function OwnerTabs({ data, ids, institutionId, tab, onTab, overview, side }, ref) {
  const visibleTabs = OWNER_TABS.filter((t) => ids.includes(t.id));
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const sectionRef = useRef<HTMLElement>(null);
  const [opened, setOpened] = useState<OwnerTab[]>([tab]);
  if (!opened.includes(tab)) setOpened([...opened, tab]);

  useImperativeHandle(ref, () => ({
    focus(target?: OwnerTab) {
      window.requestAnimationFrame(() => {
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        sectionRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        buttons.current[target ?? tab]?.focus({ preventScroll: true });
      });
    },
  }));

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (visibleTabs.length === 0) return;
    const i = visibleTabs.findIndex((t) => t.id === tab);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % visibleTabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + visibleTabs.length) % visibleTabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = visibleTabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = visibleTabs[next].id;
    onTab(id);
    buttons.current[id]?.focus();
  }

  const instId = data.institution?.id ?? institutionId;
  const atRisk = data.at_risk_students ?? [];
  // What-if starts on the batch with the most at-risk students nobody has acted on.
  const defaultBatch = [...(data.batches ?? [])]
    .filter((b) => (b.students_graded ?? 1) > 0)
    .sort((a, b) => (b.at_risk_unactioned ?? 0) - (a.at_risk_unactioned ?? 0) || a.batch.id - b.batch.id)[0];

  function panel(id: OwnerTab) {
    switch (id) {
      case "progress":
        return <ProgressPanel data={data} />;
      case "topics":
        return <TopicsPanel gaps={data.topic_gaps ?? null} hidden={data.topic_gaps_hidden ?? []} fallback={data.weakest_topics ?? []} />;
      case "behaviour":
        return <ExamBehaviourPanel behaviour={data.exam_behaviour ?? null} signals={data.signals ?? []} />;
      case "faculty":
        return <FacultyTable faculty={data.faculty ?? []} />;
      case "interventions":
        return (
          <EffectivenessCard
            institutionId={instId}
            variant="owner"
            hideCalibration
            atRiskFollowThrough={
              data.at_risk_students ? { actioned: atRisk.filter((s) => s.actioned).length, total: atRisk.length } : null
            }
          />
        );
      case "whatif":
        return (
          <WhatIfSimulator
            key={instId ?? "all"}
            institutionId={instId}
            defaultBatchId={defaultBatch?.batch.id ?? null}
            calibration={data.interventions ?? null}
          />
        );
      case "cost":
        return <CostPanel data={data} />;
    }
  }

  return (
    <section ref={sectionRef} id="owner-details" aria-label="Details" className="@container min-w-0">
        <div role="tablist" aria-label="Owner details" onKeyDown={onKey} className={cn(tabList, "grid-flow-row sm:grid-flow-row", visibleTabs.length === 4 ? "grid-cols-2 sm:grid-cols-2 @3xl:grid-cols-4" : "grid-cols-3 sm:grid-cols-3")}>
          {visibleTabs.map((t) => {
            const selected = t.id === tab;
            // aria-controls only points at panels that are in the DOM (the active one, or a kept-alive one).
            const mounted = selected || (KEEP_ALIVE.includes(t.id) && opened.includes(t.id));
            return (
              <button
                key={t.id}
                ref={(el) => {
                  buttons.current[t.id] = el;
                }}
                type="button"
                role="tab"
                id={`owner-tab-${t.id}`}
                aria-selected={selected}
                aria-label={t.label}
                title={t.label}
                aria-controls={mounted ? `owner-panel-${t.id}` : undefined}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTab(t.id)}
                className={cn(tabCls, "min-h-11 flex-col gap-1 px-1 py-2 text-center min-[701px]:flex-row min-[701px]:gap-2 min-[701px]:text-left")}
              >
                <t.icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
                <TabLabel><span className="block min-w-0 truncate whitespace-nowrap">{t.label}</span></TabLabel>
              </button>
            );
          })}
        </div>
      <div className={cn("mt-3 grid min-w-0 items-start gap-3", side && "min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(205px,0.2fr)]")}>
      <div className="min-w-0 space-y-3">
      {OWNER_TABS.map((t) => {
        const active = t.id === tab;
        const mounted = active || (KEEP_ALIVE.includes(t.id) && opened.includes(t.id));
        if (!mounted) return null;
        const listed = ids.includes(t.id);
        // Interventions and What-if draw their own panel; the other tabs sit in one here.
        const ownPanel = t.id === "interventions" || t.id === "whatif" || t.id === "progress" || t.id === "cost";
        return (
          <div
            key={t.id}
            role="tabpanel"
            id={`owner-panel-${t.id}`}
            aria-labelledby={listed ? `owner-tab-${t.id}` : undefined}
            aria-label={listed ? undefined : t.label}
            hidden={!active}
            tabIndex={0}
            className="min-w-0 rounded-panel focus-visible:outline-offset-4"
          >
            {ownPanel ? panel(t.id) : <Panel title={t.id === "topics" ? "Chapter Mastery" : t.id === "faculty" ? "Faculty Follow-through" : "Exam Behaviour"} icon={t.icon}>{panel(t.id)}</Panel>}
          </div>
        );
      })}
      {overview}
      </div>
      {side ? <aside className="min-w-0" aria-label="Next Actions">{side}</aside> : null}
      </div>
    </section>
  );
});
