import { CircleCheck, CircleMinus, ShieldCheck } from "lucide-react";
import { Panel, Tag, link, tapTarget, type Tone } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Confidence, ConfidenceLevel } from "./confidence";

export const CONFIDENCE_TONE: Record<ConfidenceLevel, Tone> = { High: "ok", Moderate: "info", Limited: "warn" };

/** Reasons shown before "Show all": what holds the level back first, then what supports it. */
const SHOWN = 4;

function Reason({ text, supports }: { text: string; supports: boolean }) {
  const Icon = supports ? CircleCheck : CircleMinus;
  return (
    <li className="flex items-start gap-2 text-dense text-fg">
      <Icon className={cn("mt-px size-4 shrink-0", supports ? "text-success" : "text-fg-muted")} strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 max-w-reading">
        <span className="sr-only">{supports ? "Supports it: " : "Lowers it: "}</span>
        {text}
      </span>
    </li>
  );
}

/**
 * "Confidence in assessment: High / Moderate / Limited" with the reasons (journey S37). It describes
 * the evidence, never the chance of a result: low confidence means little evidence, not wrong marks.
 */
export function ConfidencePanel({ confidence, className }: { confidence: Confidence; className?: string }) {
  const reasons = [...confidence.limits.map((text) => ({ text, supports: false })), ...confidence.supports.map((text) => ({ text, supports: true }))];
  const shown = reasons.slice(0, SHOWN);
  const rest = reasons.slice(SHOWN);
  return (
    <Panel
      id="confidence"
      icon={ShieldCheck}
      title="Confidence in Assessment"
      action={<Tag tone={CONFIDENCE_TONE[confidence.level]}>{confidence.level}</Tag>}
      description="How much evidence stands behind your results. Not a rank or a forecast."
      className={className}
    >
      <ul className="space-y-1.5">
        {shown.map((r) => (
          <Reason key={r.text} {...r} />
        ))}
      </ul>
      {rest.length ? (
        <details className="group mt-1.5">
          <summary className={cn(link, tapTarget, "cursor-pointer list-none whitespace-nowrap text-xs [&::-webkit-details-marker]:hidden")}>
            <span className="group-open:hidden">Show {rest.length} more</span>
            <span className="hidden group-open:inline">Show fewer</span>
          </summary>
          <ul className="mt-1.5 space-y-1.5">
            {rest.map((r) => (
              <Reason key={r.text} {...r} />
            ))}
          </ul>
        </details>
      ) : null}
      <p className="mt-3 max-w-reading border-t border-line-soft pt-3 text-dense text-fg-muted">{confidence.next}</p>
    </Panel>
  );
}
