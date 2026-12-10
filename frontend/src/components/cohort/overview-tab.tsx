"use client";

import { useState } from "react";
import { useOptionalSession } from "@/components/shell/session-context";

import { CalendarCheck, ShieldCheck } from "lucide-react";
import { link, Panel, Progress } from "@/components/ui";
import { pct1 } from "@/lib/format";
import type { Cohort } from "@/lib/types";
import { cn } from "@/lib/utils";
import { QuestionsCard, ReteachCard, StudentsCard } from "./action-cards";
import { RETEACH_LINE } from "./format";
import { AnswersPanel, DistributionPanel, ProgressPanel, SubjectPanel } from "./overview";
import { WeightMap } from "./tab-chapters";
import type { CohortTab, ParamPatch } from "./url";

function KeepWarm({ cohort }: { cohort: Cohort }) {
  const [all, setAll] = useState(false);
  const rows = (cohort.chapters ?? [])
    .filter((c) => !c.subject_level && !c.suppressed && c.students >= 3 && c.mean >= RETEACH_LINE && c.reteach_rank === null)
    .sort((a, b) => b.mean - a.mean || a.topic.localeCompare(b.topic));
  return (
    <Panel icon={ShieldCheck} title="Keep warm" className="max-[700px]:order-9">
      {rows.length ? <ul className="space-y-2 text-dense">
        {(all ? rows : rows.slice(0, 5)).map((c) => <li key={`${c.subject}-${c.topic}`} className="flex items-start gap-2">
          <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-ok-600" />
          <span className="min-w-0"><span className="line-clamp-2 break-words" title={c.topic}>{c.topic}</span><span className="mt-0.5 block whitespace-nowrap text-xs text-fg-muted">{pct1(c.mean)} · Maintain</span></span>
        </li>)}
      </ul> : <p className="text-dense text-fg-muted">No chapter meets the maintenance rule.</p>}
      {rows.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={`${link} mt-2 inline-flex min-h-11 items-center whitespace-nowrap min-[701px]:min-h-0`}>{all ? "Show fewer" : "View all"}</button> : null}

    </Panel>
  );
}

function ReleaseProgress({ cohort }: { cohort: Cohort }) {
  const released = cohort.release_counts?.released ?? 0;
  const total = released + (cohort.release_counts?.provisional ?? 0);
  return (
    <Panel icon={CalendarCheck} title="Report release progress" tone="info" className="max-[700px]:order-10">
      <p className="whitespace-nowrap text-sm tabular-nums text-heading">{released} of {total} reports released</p>
      <Progress value={released} max={Math.max(total, 1)} label="Released reports" className="mt-2" />
    </Panel>
  );
}
export function CohortOverview({ cohort, href, onReveal, onOpenKey }: {
  cohort: Cohort;
  href: (patch: ParamPatch) => string;
  onReveal: (tab: CohortTab) => void;
  onOpenKey: () => void;
}) {
  // The right rail only when it holds two cards (Report release progress is not shown to faculty);
  // otherwise Keep warm joins the second column and the two columns take the full width.
  const rail = useOptionalSession()?.role !== "faculty";
  return (
    <div className={cn("grid min-w-0 grid-cols-1 items-start gap-3", rail && "min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(222px,17.5%)]")}>
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 max-[700px]:contents min-[701px]:grid-cols-2 min-[1361px]:grid-cols-[.94fr_1.26fr]">
        <div className="contents min-[701px]:grid min-[701px]:min-w-0 min-[701px]:content-start min-[701px]:gap-3">
          <div className="min-w-0 max-[700px]:order-1"><StudentsCard cohort={cohort} /></div>
          <div className="min-w-0 max-[700px]:order-3"><SubjectPanel cohort={cohort} /></div>
          <div className="min-w-0 max-[700px]:order-6"><AnswersPanel cohort={cohort} href={href} onReveal={onReveal} /></div>
          <div className="min-w-0 max-[700px]:order-8"><ProgressPanel cohort={cohort} href={href} onReveal={onReveal} /></div>
        </div>
        <div className="contents min-[701px]:grid min-[701px]:min-w-0 min-[701px]:content-start min-[701px]:gap-3">
          <div className="min-w-0 max-[700px]:order-2"><ReteachCard cohort={cohort} /></div>
          <div className="min-w-0 max-[700px]:order-5"><WeightMap cohort={cohort} compact /></div>
          <div className="min-w-0 max-[700px]:order-7"><DistributionPanel cohort={cohort} /></div>
          {rail ? null : <KeepWarm cohort={cohort} />}
          {/* Question analysis is per paper: the Questions tab explains that rule for "latest paper each". */}
          {cohort.scope?.mode === "sitting" ? <div className="min-w-0 max-[700px]:order-11"><QuestionsCard cohort={cohort} href={href} onOpenKey={onOpenKey} onReveal={onReveal} /></div> : null}
        </div>
      </div>
      {rail ? <aside aria-label="Next steps" className="grid min-w-0 grid-cols-1 items-start gap-3 max-[700px]:contents min-[701px]:grid-cols-3 min-[1101px]:grid-cols-1">
        <KeepWarm cohort={cohort} />
        <ReleaseProgress cohort={cohort} />
      </aside> : null}
    </div>
  );
}
