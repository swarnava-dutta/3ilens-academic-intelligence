"use client";

import { useId } from "react";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";
import {
  AXIS,
  categoryColor,
  CONTEXT,
  CRITICAL_DARK,
  Empty,
  fmt,
  Frame,
  ORDINAL,
  seriesColor,
  subjectSeries,
  SURFACE,
  token,
  tipBody,
  toneColor,
  useChart,
  type Series,
  type Tone,
} from "./core";

export type DonutSegment = {
  label: string;
  value: number;
  /** Subject slot or "context". Left out, a subject name in `label` picks its slot ("Chemistry" is 2). */
  series?: Series;
  /**
   * A state instead of an identity: "good" (correct), "critical" (wrong), "warning". "blank" is an
   * lavender part with a dark border (unattempted). Wins over `series`.
   */
  tone?: Tone | "blank";
  /** Shown in the legend instead of the formatted value. */
  valueLabel?: string;
};

const SIZE = 160;
const RING = SIZE * 0.2;
const R1 = SIZE / 2;
const R0 = R1 - RING;
/** At most this many parts plus "Other". */
const MAX_PARTS = 5;
const OTHER = "Other";
/** Wrong answers retain a diagonal hatch, so colour is never the only cue. */
const HATCH = [token("answer-wrong"), CRITICAL_DARK];
const HATCH_CSS = `repeating-linear-gradient(135deg, ${HATCH[0]} 0 3px, ${HATCH[1]} 3px 6px)`;

type Part = { label: string; value: number; fill: string; blank: boolean; hatch: boolean; valueLabel?: string };

/**
 * Keeps the five largest parts (in the caller's order) and folds the rest into "Other". Parts coloured
 * from the blue ramp stop at four, so no two parts ever share a colour.
 */
function fold(segments: DonutSegment[]): DonutSegment[] {
  const live = segments.filter((s) => s.value > 0);
  const own = live.filter((s) => s.label !== OTHER);
  const named = own.every((s) => s.tone || s.series !== undefined || subjectSeries(s.label) !== undefined);
  const max = named ? MAX_PARTS : ORDINAL.length;
  if (own.length <= max) return live;
  const keep = new Set([...own].sort((a, b) => b.value - a.value).slice(0, max));
  const rest = live.filter((s) => !keep.has(s));
  return [
    ...own.filter((s) => keep.has(s)),
    { label: OTHER, value: rest.reduce((n, s) => n + s.value, 0), series: "context" },
  ];
}

function paint(parts: DonutSegment[]): Part[] {
  let ordinal = 0;
  return parts.map((s) => {
    const slot = s.series ?? subjectSeries(s.label);
    const tone = s.tone === "blank" ? undefined : s.tone;
    const blank = s.tone === "blank";
    const fill = blank
      ? token("answer-blank")
      : tone
        ? tone === "good" ? token("answer-right") : tone === "critical" ? token("answer-wrong") : toneColor(tone)
        : slot !== undefined
          ? seriesColor(slot)
          : s.label === OTHER
            ? CONTEXT
            : categoryColor(s.label) ?? ORDINAL[Math.min(ordinal++, ORDINAL.length - 1)];
    return { label: s.label, value: s.value, fill, blank, hatch: tone === "critical", valueLabel: s.valueLabel };
  });
}

/** Ring sector from angle a0 to a1 (radians, clockwise from 12 o'clock). */
function sector(a0: number, a1: number) {
  const p = (r: number, a: number) => `${R1 + r * Math.sin(a)},${R1 - r * Math.cos(a)}`;
  if (a1 - a0 >= Math.PI * 2 - 1e-6) {
    // A full ring: two half arcs each way, the hole cut by the even-odd rule.
    return (
      `M${p(R1, 0)}A${R1},${R1} 0 1 1 ${p(R1, Math.PI)}A${R1},${R1} 0 1 1 ${p(R1, 0)}Z` +
      `M${p(R0, 0)}A${R0},${R0} 0 1 0 ${p(R0, Math.PI)}A${R0},${R0} 0 1 0 ${p(R0, 0)}Z`
    );
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(R1, a0)}A${R1},${R1} 0 ${large} 1 ${p(R1, a1)}L${p(R0, a1)}A${R0},${R0} 0 ${large} 0 ${p(R0, a0)}Z`;
}

const share = (v: number, total: number) => `${Math.round((v / total) * 100)}%`;

/**
 * Part-to-whole ring with a white centre 60% of its diameter, a bold total and divided legend rows.
 * The legend sits beside the ring when the panel has room; long labels wrap. At most five parts plus
 * "Other". Colour: `tone` for states (correct teal, wrong hatched orange, unattempted lavender), else the
 * subject slot, else the blue ramp in order.
 */
export function Donut({
  segments,
  centerLabel,
  centerValue,
  unit,
  label,
  showShare = true,
  className,
}: {
  segments: DonutSegment[];
  /** 12 px text under the centre figure, e.g. "marks lost" or "questions". */
  centerLabel: string;
  /** Centre figure; defaults to the sum of the values. */
  centerValue?: string;
  unit?: string;
  /** Spoken summary; defaults to the total and every part's share. */
  label?: string;
  /** Adds a share column (whole percent) to the legend. */
  showShare?: boolean;
  className?: string;
}) {
  const c = useChart();
  const hatchId = `hatch${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const parts = paint(fold(segments));
  const total = parts.reduce((n, p) => n + p.value, 0);
  if (!parts.length || total <= 0) return <Empty />;

  const centre = centerValue ?? fmt(total, unit);
  const spoken =
    label ??
    `${centre} ${centerLabel}: ${parts.map((p) => `${p.label} ${p.valueLabel ?? fmt(p.value, unit)} (${share(p.value, total)})`).join(", ")}.`;
  const active = c.tip?.key;

  const ends = parts.map((_, i) => parts.slice(0, i + 1).reduce((n, q) => n + q.value, 0));
  const arcs = parts.map((p, i) => ({
    ...p,
    i,
    a0: ((ends[i] - p.value) / total) * Math.PI * 2,
    a1: (ends[i] / total) * Math.PI * 2,
  }));
  // Boundaries get a 2 px white line from the hole to the rim (a constant-width gap).
  const gaps = arcs.length > 1 ? arcs.map((a) => a.a0) : [];

  return (
    <Frame chart={c} className={cn("@container [print-color-adjust:exact]", className)}>
      <div className="flex flex-col items-center gap-3 @min-[18rem]:flex-row">
        <div className="relative size-32 shrink-0 @min-[30rem]:size-36">
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={spoken} className={cn("block size-full rounded-full", focusRing)} {...c.keys}>
            <circle cx={R1} cy={R1} r={R1} fill={SURFACE} />
            {parts.some((p) => p.hatch) && (
              <defs>
                <pattern id={hatchId} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width={3} height={6} fill={HATCH[0]} />
                  <rect x={3} width={3} height={6} fill={HATCH[1]} />
                </pattern>
              </defs>
            )}
            {arcs.map((a) => (
              <path
                key={a.i}
                {...c.mark(
                  tipBody(a.label, [
                    ["Value", a.valueLabel ?? fmt(a.value, unit)],
                    ["Share", share(a.value, total)],
                  ]),
                  a.i,
                )}
                d={sector(a.a0, a.a1)}
                fill={a.hatch ? `url(#${hatchId})` : a.fill}
                fillRule="evenodd"
                stroke={a.blank ? AXIS : "none"}
                strokeWidth={a.blank ? 1 : 0}
                opacity={active === undefined || active === a.i ? 1 : 0.35}
                className="transition-opacity duration-150 ease-out motion-reduce:transition-none"
              />
            ))}
            {gaps.map((g, i) => (
              <line
                key={i}
                x1={R1 + (R0 - 1) * Math.sin(g)}
                y1={R1 - (R0 - 1) * Math.cos(g)}
                x2={R1 + (R1 + 1) * Math.sin(g)}
                y2={R1 - (R1 + 1) * Math.cos(g)}
                stroke={SURFACE}
                strokeWidth={2}
                pointerEvents="none"
              />
            ))}
          </svg>
          <div aria-hidden className="pointer-events-none absolute inset-[20%] grid place-content-center justify-items-center px-1 text-center">
            <span className="text-[21px] leading-tight font-extrabold tracking-[-0.7px] text-heading">{centre}</span>
            <span className="max-w-full text-xs leading-tight text-fg-muted">{centerLabel}</span>
          </div>
        </div>
        <ul
          className={cn(
            "grid w-full min-w-0 flex-1 items-center gap-x-1.5 gap-y-1 text-xs",
            showShare ? "grid-cols-[auto_minmax(0,1fr)_auto_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto]",
          )}
        >
          {parts.map((p) => (
            <li key={p.label} className="col-span-full grid grid-cols-subgrid items-center border-b border-border-soft py-1.5">
              <span
                aria-hidden
                className={cn("size-3 rounded-[3px]", p.blank && "border border-border-strong")}
                style={{ background: p.hatch ? HATCH_CSS : p.fill }}
              />
              <span className="min-w-0 break-words text-heading">
                {p.label}
              </span>
              <span className="text-right font-semibold text-heading tabular-nums">{p.valueLabel ?? fmt(p.value, unit)}</span>
              {showShare && <span className="text-right text-fg-muted tabular-nums">{share(p.value, total)}</span>}
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}
