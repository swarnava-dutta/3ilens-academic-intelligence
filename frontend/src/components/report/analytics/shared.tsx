import { Activity, BadgeCheck, BookOpenCheck, ChartNoAxesCombined, ClipboardCheck, FileImage, FileText, History, Layers3, ListChecks, Mic, Route, ScanText, ShieldCheck, SlidersHorizontal, Target, Timer, Waypoints, type LucideIcon } from "lucide-react";
import { Children, type ComponentProps, type ReactNode } from "react";
import { ChartFrame } from "@/components/charts";
import { Notice, Panel, Tag } from "@/components/ui";
import { cn } from "@/lib/utils";
import { fmtNumber, fmtPctValue } from "../format";

const PANEL_ICONS: Record<string, LucideIcon> = {
  "audit-trail": History,
  "submission-details": ClipboardCheck,
  "release-gate": BadgeCheck,
  "roi-lab": Target,
  "question-cards": ListChecks,
  "evidence-trace": ScanText,
  "interventions-log": BookOpenCheck,
  "teaching-nudges": BookOpenCheck,
  "source-pages": FileImage,
  sources: FileImage,
  "voice-answer": Mic,
  custody: ShieldCheck,
  provenance: ShieldCheck,
  "scoring-controls": SlidersHorizontal,
  invocations: Timer,
  consistency: ClipboardCheck,
  versions: History,
  deliveries: Route,
  regrade: Activity,
  "pattern-bloom": Layers3,
  "pattern-transfer": Waypoints,
};

export function DetailPanel({ icon, className, bodyClassName, ...props }: ComponentProps<typeof Panel>) {
  return <Panel {...props} icon={icon ?? PANEL_ICONS[props.id ?? ""] ?? FileText}
    className={cn("mb-3 scroll-mt-[calc(var(--shell-top)+3.75rem)] [&>div:first-child_h3]:text-[23px] [&>div:first-child_h3]:leading-[1.35] min-[701px]:[&>div:first-child]:mx-[18px] min-[701px]:[&>div:first-child]:pt-[18px]", className)}
    bodyClassName={cn("min-[701px]:px-[18px] min-[701px]:pb-[18px]", bodyClassName)} />;
}

export function DetailTag({ className, tone, ...props }: ComponentProps<typeof Tag>) {
  const inferred = /(?:bad|danger)/.test(className ?? "") ? "bad" : /(?:warn|warning)/.test(className ?? "") ? "warn" : /(?:ok|success)/.test(className ?? "") ? "ok" : /(?:accent|primary|info)/.test(className ?? "") ? "info" : "neutral";
  return <Tag {...props} tone={tone ?? inferred} className={cn(className, "max-w-full whitespace-normal break-words")} />;
}

export function DetailDisclosure({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  return <details className={cn("min-w-0 rounded-control border border-border-soft bg-surface px-3", className)}>
    <summary className="min-h-11 cursor-pointer break-words rounded-control py-3 text-sm font-semibold text-heading focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-0">{summary}</summary>
    <div className="min-w-0 space-y-2 break-words border-t border-border-soft py-3 text-sm text-fg">{children}</div>
  </details>;
}

export function DetailItems({ children, limit = 5 }: { children: ReactNode; limit?: number }) {
  const items = Children.toArray(children);
  return <>{items.slice(0, limit)}{items.length > limit ? <li className="list-none pt-2">
    <DetailDisclosure summary={`View all ${items.length} items`}><ul className="divide-y divide-border-soft">{items.slice(limit)}</ul></DetailDisclosure>
  </li> : null}</>;
}

export function DetailChart({ title, className, ...props }: ComponentProps<typeof ChartFrame>) {
  return <DetailPanel title={title} icon={ChartNoAxesCombined} className={className}>
    <ChartFrame {...props} title={title} titleClassName="sr-only" />
  </DetailPanel>;
}

/** One plain sentence in place of a chart whose data is missing. */
export function Note({ children }: { children: ReactNode }) {
  return <Notice tone="info">{children}</Notice>;
}

/** The report's one percentage format (1 decimal). */
export const pct = (v: number) => fmtPctValue(v);

export const signedPts = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmtNumber(Math.abs(v))} pts`;
