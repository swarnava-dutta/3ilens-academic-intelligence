import type { Result, TeachingNudge } from "@/lib/types";
import { DetailItems } from "../analytics/shared";
import { cn } from "@/lib/utils";
import { ActionPlanTable, ConfusionsCard, InterventionChooser } from "../action-plan";
import { ExecutiveSummaryCard } from "../executive-summary";
import { NUDGE_LOOK, SOURCE_LABEL } from "../format";
import { QRefChip } from "../immediate-reading";
import { InterventionsPanel } from "../interventions-panel";
import { DetailTag as Pill } from "../analytics/shared";
import { DetailPanel as FoldSection } from "../analytics/shared";

function Nudge({ nudge }: { nudge: TeachingNudge }) {
  const look = NUDGE_LOOK[nudge.priority];
  return (
    <li className="py-2.5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-1.5">
        <Pill className={cn("text-xs", look.pill)}>{look.label}</Pill>
        <span className="font-semibold text-heading">{nudge.label || "Teaching nudge"}</span>
        <span className="ml-auto text-xs text-fg-muted">{SOURCE_LABEL[nudge.source]}</span>
      </div>
      <p className="mt-1 text-dense leading-relaxed text-fg">{nudge.text}</p>
      {nudge.question_refs.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {nudge.question_refs.map((q) => (
            <QRefChip key={q} q={q} />
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** "3 teaching nudges, record an intervention": only what the priorities above do not already say. */
export function teachingTeaser(result: Result): string {
  const n = result.teaching_nudges.length;
  const i = result.interventions.length;
  const text = [
    n ? `${n} teaching ${n === 1 ? "nudge" : "nudges"} for the next class` : null,
    i ? `${i} recorded ${i === 1 ? "intervention" : "interventions"}` : "record an intervention",
  ].filter(Boolean).join(", ");
  return text[0].toUpperCase() + text.slice(1);
}

/**
 * F7 "Teaching actions" (faculty): the intervention chooser and the evidence-linked action table
 * (each priority's questions listed once, in the table), teaching nudges, concept confusions when
 * there are any, the intervention log and the faculty summary.
 */
export function TeachingActions({ result }: { result: Result }) {
  return (
    <div className="space-y-4">
      <InterventionChooser result={result} showTriggers={false} />
      <ActionPlanTable result={result} />
      {result.teaching_nudges.length ? (
        <FoldSection id="teaching-nudges" title="Teaching Nudges" description="Short prompts for the next class.">
          <ul className="divide-y divide-line-soft">
            <DetailItems>{result.teaching_nudges.map((n, i) => (
              <Nudge key={`${n.label}-${i}`} nudge={n} />
            ))}
          </DetailItems></ul>
        </FoldSection>
      ) : null}
      {result.confusions.length ? <ConfusionsCard result={result} /> : null}
      <InterventionsPanel result={result} />
      <ExecutiveSummaryCard result={result} />
    </div>
  );
}
