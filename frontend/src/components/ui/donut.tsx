import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface DonutSegment {
  label: string;
  value: number;
  /** A theme colour name, CSS custom property or CSS colour value. */
  color: string;
}

export interface DonutProps {
  segments: readonly DonutSegment[];
  centre: { value: ReactNode; label: ReactNode };
  size?: number;
  legend?: boolean;
  label?: string;
  className?: string;
}

/** Answer outcomes by their short name ("right", "wrong", "blank") map to the answer-* tokens. */
const ANSWER_ALIASES: Record<string, string> = { right: "answer-right", correct: "answer-right", wrong: "answer-wrong", blank: "answer-blank" };

function segmentColor(color: string): string {
  color = ANSWER_ALIASES[color] ?? color;
  if (color.startsWith("--")) return `var(${color})`;
  if (/^[a-z][a-z0-9-]*$/i.test(color)) return `var(--color-${color}, ${color})`;
  return color;
}

export function Donut({ segments, centre, size = 144, legend = false, label = "Distribution", className }: DonutProps) {
  const listId = useId();
  const data = segments.map((segment) => ({ ...segment, value: Number.isFinite(segment.value) ? Math.max(segment.value, 0) : 0 }));
  const largest = Math.max(...data.map((segment) => segment.value), 0);
  const scaledTotal = largest > 0 ? data.reduce((sum, segment) => sum + segment.value / largest, 0) : 0;
  const { stops } = data.filter((segment) => segment.value > 0).reduce<{ angle: number; stops: string[] }>((current, segment) => {
    const next = current.angle + ((segment.value / largest) / scaledTotal) * 360;
    return { angle: next, stops: [...current.stops, `${segmentColor(segment.color)} ${current.angle}deg ${next}deg`] };
  }, { angle: 0, stops: [] });
  const diameter = Number.isFinite(size) && size > 0 ? size : 144;
  return (
    <figure aria-label={label} className={cn("m-0 flex min-w-0 flex-wrap items-center justify-center gap-3", className)}>
      <div
        role="img"
        aria-label={label}
        aria-describedby={listId}
        style={{ width: diameter, maxWidth: "100%", background: stops.length ? `conic-gradient(${stops.join(", ")})` : "var(--color-line-soft)" }}
        className="relative grid aspect-square shrink-0 place-items-center rounded-full [print-color-adjust:exact]"
      >
        <div aria-hidden className="absolute inset-[20%] rounded-full bg-surface" />
        <div aria-hidden className="relative max-w-[58%] text-center leading-tight">
          <strong className={cn("block font-extrabold tracking-[-0.04em] text-heading", diameter < 112 ? "text-xl" : "text-figure")}>{centre.value}</strong>
          <span className="mt-0.5 block text-xs text-fg-muted">{centre.label}</span>
        </div>
      </div>
      <figcaption className="sr-only">
        {centre.value} {centre.label}
        <ul id={listId}>
          {data.map((segment, index) => <li key={`${segment.label}-${index}`}>{segment.label}: {segment.value}</li>)}
          {data.length === 0 ? <li>No data to display.</li> : null}
        </ul>
      </figcaption>
      {legend ? <ul aria-label={`${label} legend`} className="grid min-w-0 flex-1 gap-1 text-xs">
        {data.map((segment, index) => <li key={`${segment.label}-${index}`} className="flex min-w-0 items-center gap-1.5 border-b border-line-soft py-1.5 last:border-b-0">
          <span aria-hidden style={{ background: segmentColor(segment.color) }} className="size-3 shrink-0 rounded-[3px]" />
          <span className="min-w-0 text-fg">{segment.label}</span>
          <span className="ml-auto shrink-0 font-semibold text-heading tabular-nums">{segment.value}</span>
        </li>)}
      </ul> : null}
    </figure>
  );
}
