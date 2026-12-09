import { tag, type Tone } from "@/components/ui/styles";
import type { Urgency } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The urgency values, in the backend's order (schemas.URGENCIES). */
export const URGENCIES: Urgency[] = ["on_track", "needs_attention", "at_risk"];

/** Urgency cut points (backend analytics.classify_urgency): <55 at risk, 55-70 needs attention, >=70 on track. */
export const AT_RISK_BELOW = 55;
export const ON_TRACK_FROM = 70;

/** The band of a percentage by score alone (the urgency rule before the weak-topic step). */
export function urgencyOf(pct: number): Urgency {
  if (pct >= ON_TRACK_FROM) return "on_track";
  if (pct >= AT_RISK_BELOW) return "needs_attention";
  return "at_risk";
}

/** The one urgency rule used everywhere (backend analytics.classify_urgency). */
const URGENCY_RULE =
  ">=70% on track, 55-70% needs attention, <55% at risk; one level worse when 2+ topics are below 40%";

export const URGENCY_LABELS: Record<Urgency, string> = {
  on_track: "On track",
  needs_attention: "Needs attention",
  at_risk: "At risk",
};

/** Status pill tone of each urgency (the shared Tag colours). */
const TONES: Record<Urgency, Tone> = {
  on_track: "ok",
  needs_attention: "warn",
  at_risk: "bad",
};

/**
 * Urgency pill (On track / Needs attention / At risk), colour-coded like every status pill. The native tooltip lists the
 * reasons and the rule; screen readers get the same text. Renders nothing without urgency.
 */
export function UrgencyBadge({
  urgency,
  reasons,
  size = "md",
  className,
}: {
  urgency: Urgency | null | undefined;
  reasons?: string[] | null;
  size?: "sm" | "md";
  className?: string;
}) {
  if (!urgency || !(urgency in TONES)) return null;
  const label = URGENCY_LABELS[urgency];
  const details = [...(reasons ?? []).filter(Boolean), `Rule: ${URGENCY_RULE}.`];
  const tooltip = `${label}\n${details.join("\n")}`;
  return (
    <span
      title={tooltip}
      className={cn(tag(TONES[urgency]), size === "sm" && "px-1.5 py-0", className)}
    >
      {label}
      <span className="sr-only">. {details.join(" ")}</span>
    </span>
  );
}
