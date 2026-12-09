import Link from "next/link";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { renderIcon, type IconProp } from "./icon";

export type StatChangeTone = "ok" | "warn" | "bad" | "neutral";

const CHANGE: Record<StatChangeTone, string> = {
  ok: "text-success",
  warn: "text-warning",
  bad: "text-danger",
  neutral: "text-fg-muted",
};

/** A unit that is a word ("marks", "days") gets a space before it; "/720" and "%" do not. */
const wordUnit = (unit: ReactNode) => typeof unit === "string" && /^[A-Za-z]/.test(unit);

/**
 * One figure on a light surface (inside a panel or a dashboard row), the light counterpart of the
 * navy KpiBand: a label, the figure with a smaller unit, then an optional change and basis.
 *
 * - Show each fact once, with its basis ("NEET pattern, submitted 8 Dec 2026"); never a figure that
 *   was not measured, and never one that repeats the table below it.
 * - `change` is signed text with a real minus sign ("−12 since the last test"); its tone is the
 *   meaning (ok better, bad worse), never decoration.
 * - With `href`, the whole stat is one link, named by its label and figure.
 */
export function Stat({
  label,
  value,
  unit,
  change,
  basis,
  href,
  size = "figure",
  icon,
  className,
}: {
  label: ReactNode;
  /** The figure, without its unit ("412"). */
  value: ReactNode;
  /** Drawn smaller after the figure ("/720", "%", "days"). */
  unit?: ReactNode;
  change?: { text: ReactNode; tone?: StatChangeTone };
  basis?: ReactNode;
  href?: string;
  /** `figure` (24 px, default) or `sm` (16 px) for a dense row of stats. */
  size?: "figure" | "sm";
  icon?: IconProp;
  className?: string;
}) {
  const labelId = useId();
  const figureId = `${labelId}-figure`;
  const figure = (
    <>
      <span className={size === "figure" ? "text-figure font-extrabold tracking-[-0.04em] text-heading" : "text-base font-bold text-heading"}>{value}</span>
      {unit ? (
        <span className="ml-0.5 text-sm text-fg-muted">
          {wordUnit(unit) ? " " : null}
          {unit}
        </span>
      ) : null}
    </>
  );
  return (
    <div data-surface="light" className={cn("relative flex min-w-0 flex-col items-center justify-center rounded-panel border border-accent-50 bg-kpi p-3 text-center shadow-panel", href && "min-h-11", className)}>
      {icon ? <span aria-hidden className="mb-1 flex size-[30px] items-center justify-center text-kpi-icon [&>svg]:size-[30px]">{renderIcon(icon, "size-[30px] shrink-0")}</span> : null}
      <p id={labelId} className="text-xs font-bold text-heading">
        {label}
      </p>
      <p className="mt-1 tabular-nums">
        {href ? (
          <Link
            id={figureId}
            href={href}
            aria-labelledby={`${labelId} ${figureId}`}
            className="rounded-control decoration-kpi-icon/45 underline-offset-2 after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:underline focus-visible:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {figure}
          </Link>
        ) : (
          figure
        )}
      </p>
      {change ? <p className={cn("mt-0.5 text-xs", CHANGE[change.tone ?? "neutral"])}>{change.text}</p> : null}
      {basis ? <p className="mt-1 text-xs text-fg-muted">{basis}</p> : null}
    </div>
  );
}
