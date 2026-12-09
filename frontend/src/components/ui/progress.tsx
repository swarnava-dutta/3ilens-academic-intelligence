import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ProgressTone = "green" | "lime" | "blue";

export interface ProgressProps {
  value: number;
  max?: number;
  tone?: ProgressTone;
  label?: ReactNode;
  className?: string;
}

const FILL: Record<ProgressTone, string> = {
  green: "bg-track",
  lime: "bg-track-lime",
  blue: "bg-linear-to-r from-series-1 to-highlight",
};

export function Progress({ value, max = 100, tone = "green", label, className }: ProgressProps) {
  const labelId = useId();
  const limit = Number.isFinite(max) && max > 0 ? max : 100;
  const current = Number.isFinite(value) ? Math.min(Math.max(value, 0), limit) : 0;
  const labelled = label !== undefined && label !== null;
  return (
    <div className={cn("min-w-0", className)}>
      {labelled ? <p id={labelId} className="mb-1.5 text-xs font-semibold text-heading">{label}</p> : null}
      <div
        role="progressbar"
        aria-labelledby={labelled ? labelId : undefined}
        aria-label={labelled ? undefined : "Progress"}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={current}
        className="h-[9px] min-w-7 overflow-hidden rounded-control bg-line [print-color-adjust:exact]"
      >
        <div className={cn("h-full rounded-control", FILL[tone])} style={{ width: `${(current / limit) * 100}%` }} />
      </div>
    </div>
  );
}
