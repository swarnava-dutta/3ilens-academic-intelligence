import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Panel } from "@/components/ui/panel";
import { clampPct } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Panel with an icon-titled header row (`Panel` in components/ui); `icon` is drawn before the title.
 * `id` is the section anchor (and the heading id prefix); scroll targets stop below the shell bar and
 * the report's sticky section nav (md and up).
 */
export function SectionCard({
  id,
  title,
  description,
  icon,
  action,
  className,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Panel
      id={id}
      titleId={`${id}-title`}
      title={title}
      description={description}
      icon={icon}
      action={action}
      className={cn("scroll-mt-[calc(var(--shell-top)+1rem)] md:scroll-mt-[calc(var(--shell-top)+4.75rem)]", className)}
    >
      {children}
    </Panel>
  );
}

/** Small rectangular tag; pair with a tone such as "bg-ok-50 text-ok-600" (or use tag(tone) from components/ui). */
export function Pill({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-medium tabular-nums",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Horizontal CSS meter (0-100). Optional threshold marker. */
export function MeterBar({
  percent,
  label,
  valueText,
  fillClass = "bg-series-1",
  trackClass = "bg-line-soft",
  markerPercent,
  markerLabel,
  className,
  size = "md",
}: {
  percent: number;
  label: string;
  valueText?: string;
  fillClass?: string;
  trackClass?: string;
  markerPercent?: number;
  markerLabel?: string;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const p = clampPct(percent);
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p)}
      aria-valuetext={valueText ?? `${Math.round(p)}%`}
      className={cn(
        "relative w-full rounded-tag [print-color-adjust:exact]",
        size === "sm" ? "h-1.5" : size === "lg" ? "h-2.5" : "h-2",
        trackClass,
        className,
      )}
    >
      <div
        className={cn("h-full rounded-tag", fillClass)}
        style={{ width: `${p}%` }}
      />
      {markerPercent !== undefined ? (
        <div
          aria-hidden
          title={markerLabel}
          className="absolute -top-1 -bottom-1 w-0.5 bg-ink-900"
          style={{ left: `calc(${clampPct(markerPercent)}% - 1px)` }}
        />
      ) : null}
    </div>
  );
}
