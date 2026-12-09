"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Activity, BookOpen, CircleHelp, LayoutDashboard, TrendingUp, Users } from "lucide-react";
import { Tabs, TabList, Tab, TabPanel } from "@/components/ui";
import type { CohortTab } from "./url";

export interface RevealRequest {
  tab: CohortTab;
  n: number;
}

export interface TabDef {
  id: CohortTab;
  label: string;
  count?: number | null;
}

const ICONS = {
  overview: LayoutDashboard,
  chapters: BookOpen,
  questions: CircleHelp,
  students: Users,
  behaviour: Activity,
  progress: TrendingUp,
};

export function CohortTabs({
  tabs,
  selected,
  onSelect,
  reveal,
  children,
}: {
  tabs: TabDef[];
  selected: CohortTab;
  onSelect: (tab: CohortTab) => void;
  reveal?: RevealRequest | null;
  children: ReactNode;
}) {
  const section = useRef<HTMLElement>(null);
  const focused = useRef(0);
  const active = tabs.find((t) => t.id === selected)?.id ?? tabs[0]?.id;
  const revealN = reveal?.n ?? 0;
  const revealTab = reveal?.tab ?? null;

  useEffect(() => {
    if (revealN <= 0) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    section.current?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
  }, [revealN]);

  useEffect(() => {
    if (revealN <= 0 || focused.current === revealN || revealTab !== active) return;
    focused.current = revealN;
    section.current?.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')?.focus({ preventScroll: true });
  }, [revealN, revealTab, active]);

  return (
    <section ref={section} id="cohort-details" aria-label="Cohort intelligence" className="min-w-0 scroll-mt-4">
      <Tabs value={active} onValueChange={(value) => onSelect(value as CohortTab)}>
        <TabList label="Cohort intelligence" className="gap-2 max-[700px]:grid-cols-3">
          {tabs.map((t) => (
            <Tab key={t.id} value={t.id} icon={ICONS[t.id]} className="gap-1.5 px-2 text-xs min-[701px]:text-dense">
              {t.label}
              {typeof t.count === "number" ? <span className="ml-1 font-normal tabular-nums">{t.count}</span> : null}
            </Tab>
          ))}
        </TabList>
        {tabs.map((t) => <TabPanel key={t.id} value={t.id} className="pt-3">{t.id === active ? children : null}</TabPanel>)}
      </Tabs>
    </section>
  );
}
