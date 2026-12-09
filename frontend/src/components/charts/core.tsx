"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

export type Domain = [number, number];
export type Series = 1 | 2 | 3 | 4 | "context";
export type Tone = "default" | "good" | "warning" | "critical" | "context";

/** A colour token of the theme (src/app/globals.css, the one source) as a CSS value for SVG and styles. */
export const token = (name: string) => `var(--color-${name})`;

// The theme's colour tokens, read as CSS variables, so a token change reaches every chart. A series
// colour follows the entity, never its rank: 1 Physics (and any single series), 2 Chemistry, 3 Botany
// or Biology, 4 Zoology.
export const SERIES = [token("series-1"), token("series-2"), token("series-3"), token("series-4")];
/** Batch average, previous test, "Other" (series-context / line-strong). */
export const CONTEXT = token("series-context");
export const CRITICAL = token("bad-600");
/** Dark stripe of the wrong-answer hatch. */
export const CRITICAL_DARK = token("bad-700");
const STATUS = { good: token("ok-600"), warning: token("warn-500"), critical: CRITICAL };
/** Sequential ramp for heat strips, light to dark. */
export const SEQUENTIAL = [token("seq-1"), token("seq-2"), token("seq-3"), token("seq-4"), token("seq-5")];
/**
 * Categories that are not subjects (topics, reasons): series-1 ramp steps from dark to light, so they
 * never borrow a subject's colour. Order the categories largest first.
 */
export const ORDINAL = [SEQUENTIAL[4], SEQUENTIAL[3], SEQUENTIAL[2], SEQUENTIAL[1]];
/** Direct labels use the same dark ink as panel headings. */
export const INK = token("heading");
/** ink-900: headings, and text on the light steps of the sequential ramp. */
export const INK_900 = token("ink-900");
/** Body text on a mark. */
export const FG = token("fg");
/** Axis labels. */
export const MUTED = token("fg-muted");
/** Dark baselines; light gridlines remain separate. */
export const AXIS = token("fg-muted");
/** Horizontal gridlines (line-soft). */
export const GRID = token("line-soft");
/** Panel surface: the 2 px gaps between marks and the ring around dots. */
export const SURFACE = token("surface");
/** Background bands of a bullet chart, light to dark (band-1 to band-4). */
export const BANDS = [token("band-1"), token("band-2"), token("band-3"), token("band-4")];
/** Chart text size in px (text-xs). */
const FONT_PX = 12;
/** Shared initial width for SVG geometry until the frame has a positive measurement. */
const FALLBACK_WIDTH = 320;

export const seriesColor = (s: Series) => (s === "context" ? CONTEXT : SERIES[s - 1]);
export const toneColor = (t: Tone = "default") =>
  t === "default" ? SERIES[0] : t === "context" ? CONTEXT : STATUS[t];

const SUBJECT_SLOTS: Record<string, Series> = {
  physics: 1,
  chemistry: 2,
  botany: 3,
  biology: 3,
  zoology: 4,
  other: "context",
};

/** The fixed series slot of a NEET subject ("Physics" 1 ... "Zoology" 4, "Other" context), else undefined. */
export const subjectSeries = (name: string | null | undefined): Series | undefined =>
  name ? SUBJECT_SLOTS[name.trim().toLowerCase()] : undefined;

const CATEGORY_COLORS: Record<string, string> = {
  "conceptual gap": "var(--color-cause-concept, var(--color-danger))",
  "concept gap": "var(--color-cause-concept, var(--color-danger))",
  "time pressure": "var(--color-cause-time, var(--color-answer-wrong))",
  "careless error": "var(--color-cause-careless, var(--color-series-4))",
  misreading: "var(--color-cause-misread, var(--color-primary))",
  misread: "var(--color-cause-misread, var(--color-primary))",
  right: token("answer-right"),
  correct: token("answer-right"),
  wrong: token("answer-wrong"),
  blank: token("answer-blank"),
  "left blank": token("answer-blank"),
};

/** Known answer outcomes and error causes keep their identity across chart types. */
export const categoryColor = (name: string) => CATEGORY_COLORS[name.trim().toLowerCase().replace(/[_-]+/g, " ")];

/** 1 decimal, half up (12.35 -> 12.4; toFixed would give 12.3 from binary rounding). */
export const round1 = (v: number) => Math.round(v * 10) / 10;
export const fmt = (v: number, unit = "") => `${round1(v)}${unit}`;
const signed = (v: number, unit = "") =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmt(Math.abs(v), unit)}`;
/** A change between two percentages is in points. */
export const delta = (v: number, unit = "") => signed(v, unit === "%" ? " pts" : unit);

export const scale =
  ([d0, d1]: Domain, [r0, r1]: Domain) =>
  (v: number) =>
    r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);

function step(lo: number, hi: number, n: number) {
  const raw = (hi - lo) / n || 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const e = raw / p;
  return (e < 1.5 ? 1 : e < 3 ? 2 : e < 7 ? 5 : 10) * p;
}

/** Rounds an extent outwards to tick boundaries. */
export function nice(lo: number, hi: number): Domain {
  const top = hi > lo ? hi : lo + 1;
  const s = step(lo, top, 5);
  return [Math.floor(lo / s) * s, Math.ceil(top / s) * s];
}

function ticks([lo, hi]: Domain, n = 5) {
  const s = step(lo, hi, n);
  const out: number[] = [];
  for (let v = Math.ceil(lo / s) * s; v <= hi + s / 1e6; v += s) out.push(Number(v.toPrecision(10)));
  return out;
}

/** About how many ticks fit along `px` without labels touching. */
export const tickCount = (px: number) => Math.max(2, Math.min(6, Math.floor(px / 70)));

let ctx: CanvasRenderingContext2D | null | undefined;

/** Width of chart text (12 px); measured with the page font in the browser, estimated on the server. */
export function textWidth(s: string) {
  if (typeof document === "undefined") return s.length * 6.3;
  if (ctx === undefined) {
    ctx = document.createElement("canvas").getContext("2d");
    if (ctx) ctx.font = `${FONT_PX}px ${getComputedStyle(document.body).fontFamily}`;
  }
  return ctx ? ctx.measureText(s).width : s.length * 6.3;
}

/** Greedy word wrap into at most `max` lines of `px` width; cut text ends in an ellipsis. */
function wrap(text: string, px: number, max = 2) {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = lines.length - 1;
    if (last >= 0 && textWidth(`${lines[last]} ${word}`) <= px) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  return lines.slice(0, max).map((l, i) => {
    if (textWidth(l) <= px && (i < max - 1 || lines.length <= max)) return l;
    let t = l;
    while (t.length > 1 && textWidth(`${t}…`) > px) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  });
}

/** Rectangle path with only the corners on the `end` side rounded. */
export function bar(x: number, y: number, w: number, h: number, end?: "top" | "right" | "bottom" | "left") {
  const ww = Math.max(w, 0);
  const r = end ? Math.min(5, ww / 2, h / 2) : 0;
  const [tl, tr, br, bl] = {
    top: [r, r, 0, 0],
    right: [0, r, r, 0],
    bottom: [0, 0, r, r],
    left: [r, 0, 0, r],
    none: [0, 0, 0, 0],
  }[end ?? "none"];
  return (
    `M${x + tl},${y}H${x + ww - tr}a${tr},${tr} 0 0 1 ${tr},${tr}V${y + h - br}` +
    `a${br},${br} 0 0 1 ${-br},${br}H${x + bl}a${bl},${bl} 0 0 1 ${-bl},${-bl}V${y + tl}` +
    `a${tl},${tl} 0 0 1 ${tl},${-tl}Z`
  );
}

export function extremes(items: { label: string; value: number }[], f: (v: number) => string) {
  const s = [...items].sort((a, b) => b.value - a.value);
  const lo = s[s.length - 1];
  return `Highest ${s[0].label} (${f(s[0].value)}), lowest ${lo.label} (${f(lo.value)}).`;
}

type Tip = { x: number; y: number; body: ReactNode; key?: number | string };
type MarkInfo = { body: ReactNode; key?: number | string };

const STEP_KEYS: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i) => i + 1,
  ArrowDown: (i) => i + 1,
  ArrowLeft: (i) => i - 1,
  ArrowUp: (i) => i - 1,
  Home: () => 0,
  End: (_, n) => n - 1,
};

/**
 * Container width (fed by `Frame`) plus a shared tooltip. `mark()` returns the props that show it on
 * hover; `keys` makes a plot one tab stop whose arrow keys (and Home, End, Esc) step through the marks
 * in document order and show the same tooltip.
 */
export function useChart() {
  const [measuredWidth, setW] = useState(0);
  const w = Number.isFinite(measuredWidth) && measuredWidth > 0 ? measuredWidth : FALLBACK_WIDTH;
  const [tip, setTip] = useState<Tip | null>(null);
  const marks = useRef(new Map<Element, MarkInfo>());
  const cursor = useRef(-1);

  const place = (el: Element, { body, key }: MarkInfo) => {
    const a = el.closest("[data-chart]")?.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    if (a) setTip({ x: b.left + b.width / 2 - a.left, y: b.top - a.top, body, key });
  };

  const mark = (body: ReactNode, key?: number | string) => ({
    "data-mark": "",
    ref: (el: Element | null) => {
      if (!el) return;
      marks.current.set(el, { body, key });
      return () => {
        marks.current.delete(el);
      };
    },
    onMouseEnter: (e: { currentTarget: Element }) => place(e.currentTarget, { body, key }),
    onMouseLeave: () => setTip(null),
  });

  const walk = (root: Element, to: (i: number, n: number) => number) => {
    const els = [...root.querySelectorAll("[data-mark]")];
    if (!els.length) return;
    const i = Math.max(0, Math.min(els.length - 1, to(cursor.current, els.length)));
    cursor.current = i;
    const info = marks.current.get(els[i]);
    if (info) place(els[i], info);
  };

  const keys = {
    tabIndex: 0,
    onFocus: (e: FocusEvent<Element>) => {
      // Keyboard focus only: a click already shows the hovered mark.
      if (e.currentTarget.matches(":focus-visible")) walk(e.currentTarget, (i) => Math.max(i, 0));
    },
    onBlur: () => setTip(null),
    onKeyDown: (e: KeyboardEvent<Element>) => {
      if (e.key === "Escape") return setTip(null);
      const to = STEP_KEYS[e.key];
      if (!to) return;
      e.preventDefault();
      walk(e.currentTarget, to);
    },
  };

  return { w, setW, tip, mark, keys };
}

type Chart = ReturnType<typeof useChart>;

function Tooltip({ chart: { tip, w } }: { chart: Chart }) {
  if (!tip) return null;
  const tx = tip.x < 90 ? "0" : tip.x > w - 90 ? "-100%" : "-50%";
  const left = Math.max(8, Math.min(w - 8, tip.x));
  const maxWidth = Math.max(0, tx === "0" ? w - left - 8 : tx === "-100%" ? left - 8 : Math.min(left - 8, w - left - 8) * 2);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-10 max-w-full rounded-control border border-border bg-surface px-2.5 py-1.5 text-xs leading-5 break-words text-heading shadow-overlay"
      style={{ left, maxWidth, top: tip.y - 6, transform: `translate(${tx}, -100%)` }}
    >
      {tip.body}
    </div>
  );
}

/** Tooltip content: the title, then one row per value (the value leads: darker and heavier than its label). */
export function tipBody(title: string, rows: [label: string, value: string, color?: string][]) {
  return (
    <>
      <div className="font-semibold text-heading">{title}</div>
      {rows.map(([label, value, color]) => (
        <div key={label} className="flex items-center gap-1.5">
          {color && <span aria-hidden className="size-3 shrink-0 rounded-[3px]" style={{ background: color }} />}
          <span className="min-w-0 text-fg-muted">{label}</span>
          <span className="ml-auto shrink-0 pl-3 font-semibold text-heading tabular-nums">{value}</span>
        </div>
      ))}
    </>
  );
}

/** Measures its width into the chart and hosts the tooltip. */
export function Frame({ chart, className, style, children }: {
  chart: Chart;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { setW } = chart;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const width = Math.floor(element.getBoundingClientRect().width);
      if (Number.isFinite(width) && width > 0) setW(width);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(element);
    return () => ro.disconnect();
  }, [setW]);
  return (
    <div ref={ref} data-chart className={cn("relative min-w-0 max-w-full", className)} style={style}>
      {children}
      <Tooltip chart={chart} />
    </div>
  );
}

/**
 * SVG drawn at true pixel size, so text never scales with the container. The plot is one tab stop
 * with a visible focus ring; its arrow keys walk the marks (see `useChart`). Pass `focusable={false}`
 * when every value is already printed beside the plot.
 */
export function Plot({
  chart,
  h,
  label,
  focusable = true,
  children,
}: {
  chart: Chart;
  h: number;
  label: string;
  focusable?: boolean;
  children: ReactNode;
}) {
  const width = Number.isFinite(chart.w) && chart.w > 0 ? chart.w : FALLBACK_WIDTH;
  return (
    <Frame chart={chart} style={{ height: h }}>
      <svg
        role="img"
        aria-label={label}
        width="100%"
        height={h}
        viewBox={`0 0 ${width} ${h}`}
        className={cn("block max-w-full rounded-control text-xs tabular-nums [print-color-adjust:exact]", focusable && focusRing)}
        {...(focusable ? chart.keys : {})}
      >
        {children}
      </svg>
    </Frame>
  );
}

export function Empty() {
  return <p className="text-sm text-fg-muted">No data to show yet.</p>;
}

/** Compact key with rounded 12 px swatches and a soft divider under each item. */
export function Legend({
  items,
  shape = "square",
}: {
  items: { label: string; color: string }[];
  shape?: "square" | "dot";
}) {
  return (
    <ul className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
      {items.map((d) => (
        <li key={d.label} className="flex min-w-0 items-center gap-1.5 border-b border-border-soft py-1">
          <span
            aria-hidden
            className={cn("size-3 shrink-0", shape === "dot" ? "rounded-full" : "rounded-[3px]")}
            style={{ background: d.color }}
          />
          <span className="min-w-0 break-words">{d.label}</span>
        </li>
      ))}
    </ul>
  );
}

export function Text({
  x,
  y,
  text,
  width,
  anchor = "middle",
  max = 2,
  fill = MUTED,
  dy = "0",
}: {
  x: number;
  y: number;
  text: string;
  width: number;
  anchor?: "start" | "middle" | "end";
  max?: number;
  fill?: string;
  dy?: string;
}) {
  return (
    <text x={x} y={y} textAnchor={anchor} fill={fill}>
      {wrap(text, width, max).map((l, i) => (
        <tspan key={i} x={x} dy={i ? 14 : dy}>
          {l}
        </tspan>
      ))}
    </text>
  );
}

export const axisWidth = (domain: Domain, unit?: string, n?: number) =>
  Math.max(...ticks(domain, n).map((t) => textWidth(fmt(t, unit)))) + 10;

/** Horizontal grid lines with value labels on the left. */
export function HGrid(p: {
  y: (v: number) => number;
  domain: Domain;
  x0: number;
  x1: number;
  unit?: string;
  n?: number;
  int?: boolean;
}) {
  return (
    <>
      {ticks(p.domain, p.n)
        .filter((t) => !p.int || Number.isInteger(t))
        .map((t) => (
          <g key={t}>
            <line x1={p.x0} x2={p.x1} y1={p.y(t)} y2={p.y(t)} stroke={GRID} shapeRendering="crispEdges" />
            <text x={p.x0 - 6} y={p.y(t)} dy="0.32em" textAnchor="end" fill={MUTED}>
              {fmt(t, p.unit)}
            </text>
          </g>
        ))}
    </>
  );
}

/** Vertical grid lines with value labels underneath. */
export function VGrid(p: { x: (v: number) => number; domain: Domain; y0: number; y1: number; unit?: string; n?: number }) {
  return (
    <>
      {ticks(p.domain, p.n).map((t) => (
        <g key={t}>
          <line x1={p.x(t)} x2={p.x(t)} y1={p.y0} y2={p.y1} stroke={GRID} shapeRendering="crispEdges" />
          <text x={p.x(t)} y={p.y1 + 14} textAnchor="middle" fill={MUTED}>
            {fmt(t, p.unit)}
          </text>
        </g>
      ))}
    </>
  );
}
