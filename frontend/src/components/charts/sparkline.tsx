import { CRITICAL, SURFACE, token } from "./core";
import { cn } from "@/lib/utils";

/** A thin blue trend; the last dot can carry a separate state. */
const LINE = token("primary");

/**
 * Tiny score trend for a table row: a 2px polyline over up to ~6 values (oldest first) with the
 * last point as a dot in `lastColor`. Draws nothing under 3 real points (a line through two points
 * is not a trend). Decorative (aria-hidden): the caller must render the same
 * information as text (the delta chip and an sr-only sentence). The y range is the series' own
 * span padded to at least `minSpan` points, so a 5-point move is visible without exaggerating a
 * 1-point wobble.
 */
export function Sparkline({
  values,
  lastColor = LINE,
  width = 72,
  height = 24,
  minSpan = 20,
  className,
}: {
  values: number[];
  lastColor?: string;
  width?: number;
  height?: number;
  minSpan?: number;
  className?: string;
}) {
  const pts = values.filter((v) => Number.isFinite(v));
  if (pts.length < 3) return null;
  const pad = 4; // room for the dot and its ring
  let lo = Math.min(...pts);
  let hi = Math.max(...pts);
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const x = (i: number) => pad + (i * (width - 2 * pad)) / (pts.length - 1);
  const y = (v: number) => pad + ((hi - v) / (hi - lo)) * (height - 2 * pad);
  const d = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const last = pts.length - 1;
  return (
    <svg
      aria-hidden
      focusable="false"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("max-w-full shrink-0 [print-color-adjust:exact]", className)}
    >
      <path d={d} fill="none" stroke={LINE} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
      {pts.slice(0, last).map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={1.5} fill={LINE} />)}
      <circle cx={x(last)} cy={y(pts[last])} r={4} fill={lastColor} stroke={SURFACE} strokeWidth={1.5} />
    </svg>
  );
}

/** Rounded share track; decorative, pair it with the number. */
export function ShareBar({
  value,
  max,
  color = CRITICAL,
  className,
}: {
  value: number;
  max: number;
  color?: string;
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <span aria-hidden className={cn("relative block h-[9px] overflow-hidden rounded-full bg-table-head", className)}>
      <span
        className="absolute inset-y-0 left-0 rounded-full [print-color-adjust:exact]"
        style={{ width: `${pct}%`, background: color }}
      />
    </span>
  );
}
