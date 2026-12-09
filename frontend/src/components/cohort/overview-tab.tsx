"use client";

import { useState } from "react";
import { Ban, CalendarCheck, Check } from "lucide-react";
import { btn, link, Notice, Panel, Progress } from "@/components/ui";
import { pct1, plural } from "@/lib/format";
import type { Cohort, CohortChapter } from "@/lib/types";
import { QuestionsCard, ReteachCard, RevealLink, StudentsCard } from "./action-cards";
import { RETEACH_LINE } from "./format";
import { AnswersPanel, DistributionPanel, ProgressPanel, ScoreSpread, SubjectPanel } from "./overview";
import { WeightMap } from "./tab-chapters";
import type { CohortTab, ParamPatch } from "./url";

function Deprioritize({ cohort }: { cohort: Cohort }) {
  const [all, setAll] = useState(false);
  const rows = (cohort.chapters ?? [])
    .filter((c) => !c.subject_level && !c.suppressed && c.students >= 3 && c.mean >= RETEACH_LINE && c.reteach_rank === null)
    .sort((a, b) => b.mean - a.mean || a.topic.localeCompare(b.topic));
  return (
    <Panel icon={Ban} title="What to Deprioritize" tone="warn">
      {rows.length ? <ul className="space-y-2 text-dense">
        {(all ? rows : rows.slice(0, 5)).map((c) => <li key={`${c.subject}-${c.topic}`} className="flex items-start gap-2">
          <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning" />
          <span className="min-w-0"><span className="line-clamp-2 break-words" title={c.topic}>{c.topic}</span><span className="mt-0.5 block whitespace-nowrap text-xs text-fg-muted">{pct1(c.mean)} · Keep Warm</span></span>
        </li>)}
      </ul> : <p className="text-dense text-fg-muted">No chapter meets the maintenance rule.</p>}
      {rows.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={`${link} mt-2 inline-flex min-h-11 items-center whitespace-nowrap min-[701px]:min-h-0`}>{all ? "Show Fewer" : "View All"}</button> : null}
      <Notice tone="warn" className="mt-3">Keep these chapters in revision. Re-teach the gaps first.</Notice>
    </Panel>
  );
}

function Milestone({ cohort, href, onReveal }: { cohort: Cohort; href: (patch: ParamPatch) => string; onReveal: (tab: CohortTab) => void }) {
  const released = cohort.release_counts?.released ?? 0;
  const provisional = cohort.release_counts?.provisional ?? 0;
  const total = released + provisional;
  const logged = cohort.interventions_logged ?? 0;
  return (
    <Panel icon={CalendarCheck} title="Next Milestone" tone="info">
      <p className="text-center text-sm font-bold text-heading">{provisional ? "Release Class Reports" : "Track the Next Test"}</p>
      <p className="mt-2 whitespace-nowrap text-center text-figure font-extrabold tabular-nums text-heading">{released}<span className="ml-1 text-sm font-normal text-fg-muted">/ {total}</span></p>
      <Progress value={released} max={Math.max(total, 1)} label="Reports Released" className="mt-2" />
      <p className="mt-3 flex items-start gap-2 text-xs text-fg-muted">
        {logged > 0 ? <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-plan-done,var(--color-success))] text-white"><Check aria-hidden className="size-3.5" /></span> : null}
        {plural(logged, "intervention")} logged · Measured at the next test
      </p>
      <RevealLink href={href({ tab: provisional ? "students" : "progress", release: provisional ? "provisional" : null })} tab={provisional ? "students" : "progress"} onReveal={onReveal} className={`${btn.primary} mt-3 w-full whitespace-nowrap text-center no-underline`}>
        {provisional ? "Review & Release" : "View Progress"}
      </RevealLink>
    </Panel>
  );
}

export function CohortOverview({ cohort, href, onLog, onReveal, onOpenKey, onPickTest }: {
  cohort: Cohort;
  href: (patch: ParamPatch) => string;
  onLog: (chapter: CohortChapter) => void;
  onReveal: (tab: CohortTab) => void;
  onOpenKey: () => void;
  onPickTest: () => void;
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(222px,17.5%)]">
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 min-[701px]:grid-cols-2 min-[1361px]:grid-cols-[.94fr_1.26fr]">
        <div className="contents min-[701px]:grid min-[701px]:min-w-0 min-[701px]:content-start min-[701px]:gap-3">
          <div className="min-w-0 max-[700px]:order-1"><StudentsCard cohort={cohort} href={href} onReveal={onReveal} /></div>
          <div className="min-w-0 max-[700px]:order-3"><SubjectPanel cohort={cohort} /></div>
          <div className="min-w-0 max-[700px]:order-5"><AnswersPanel cohort={cohort} href={href} onReveal={onReveal} /></div>
          <div className="min-w-0 max-[700px]:order-7"><ProgressPanel cohort={cohort} href={href} onReveal={onReveal} /></div>
        </div>
        <div className="contents min-[701px]:grid min-[701px]:min-w-0 min-[701px]:content-start min-[701px]:gap-3">
          {(cohort.scope?.students ?? 0) > 1 ? <div className="min-w-0 max-[700px]:order-2"><ScoreSpread cohort={cohort} /></div> : null}
          <div className="min-w-0 max-[700px]:order-4"><WeightMap cohort={cohort} compact /></div>
          <div className="min-w-0 max-[700px]:order-6"><DistributionPanel cohort={cohort} /></div>
          <div className="min-w-0 max-[700px]:order-8"><QuestionsCard cohort={cohort} href={href} onOpenKey={onOpenKey} onPickTest={onPickTest} onReveal={onReveal} /></div>
        </div>
      </div>
      <aside aria-label="Class Plan and Next Steps" className="grid min-w-0 grid-cols-1 items-start gap-3 min-[701px]:grid-cols-3 min-[1101px]:grid-cols-1">
        <ReteachCard cohort={cohort} href={href} onLog={onLog} onReveal={onReveal} />
        <Deprioritize cohort={cohort} />
        <Milestone cohort={cohort} href={href} onReveal={onReveal} />
      </aside>
    </div>
  );
}
