"use client";

import { cn } from "@/lib/utils";
import { DataTable } from "./chart-frame";
import {
  type Domain,
  Empty,
  fmt,
  FG,
  INK_900,
  Legend,
  MUTED,
  nice,
  Plot,
  scale,
  SERIES,
  seriesColor,
  subjectSeries,
  SURFACE,
  Text,
  textWidth,
  tipBody,
  useChart,
  type Series,
  token,
} from "./core";

/** Exact quadrant colours and dot treatment from the approved interactive demo. */
const DEMO_QUADRANT = {
  quick: { fill: "var(--color-quad-quick)", ink: "var(--color-quad-quick-ink)" },
  priority: { fill: "var(--color-quad-priority)", ink: "var(--color-quad-priority-ink)" },
  deprioritize: { fill: "var(--color-quad-deprioritize)", ink: "var(--color-quad-deprioritize-ink)" },
  maintain: { fill: "var(--color-quad-maintain)", ink: "var(--color-quad-maintain-ink)" },
  axis: "var(--color-quad-axis)",
  dot: "var(--color-quad-dot)",
  dotShadow: "drop-shadow(0 1px 2px rgb(24 56 75 / 0.33))",
} as const;

function cornerTone(name: string, fallback: "quick" | "priority" | "deprioritize" | "maintain") {
  if (/quick|revise briefly/i.test(name)) return DEMO_QUADRANT.quick;
  if (/deprioriti[sz]e|later|low impact/i.test(name)) return DEMO_QUADRANT.deprioritize;
  if (/maintain|keep sharp|stable/i.test(name)) return DEMO_QUADRANT.maintain;
  if (/priority|first|focus heavily/i.test(name)) return DEMO_QUADRANT.priority;
  return DEMO_QUADRANT[fallback];
}

export type QuadrantPoint = {
  /** Topic or chapter name: tooltip, table and spoken summary. */
  label: string;
  x: number;
  y: number;
  /** Subject name: colours the dot's accent ring and names it in the legend. */
  subject?: string;
  /** Overrides the colour slot from `subject`. */
  series?: Series;
  /** Number printed in the dot, matching the study list; defaults to the point's position (1-based). */
  tag?: string | number;
};

export type QuadrantCorners = { topLeft: string; topRight: string; bottomLeft: string; bottomRight: string };

/**
 * Default corner names for x = share of NEET marks and y = your accuracy: heavy and weak is "Fix first",
 * heavy and strong "Keep sharp", light and weak "Quick wins", light and strong "Later".
 */
const CORNERS: QuadrantCorners = {
  topLeft: "Later",
  topRight: "Keep sharp",
  bottomLeft: "Quick wins",
  bottomRight: "Fix first",
};

const R = 10;
const MARK_GAP = 2 * R + 2;
const HIT = 22;
const PAD = { top: 10, right: 12, bottom: 22 };
const LABEL_H = 14;

const safeDomain = (domain: Domain | undefined, fallback: Domain): Domain =>
  domain?.every(Number.isFinite) && domain[1] > domain[0] ? domain : fallback;

type Box = { x0: number; y0: number; x1: number; y1: number };
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

type Mark = {
  cx: number;
  cy: number;
  points: (QuadrantPoint & { n: string })[];
  color: string;
  text: string;
  /** Nearby points that cannot be separated: drawn once, as a count. */
  count: boolean;
};

/** Merge touching marks, checking again whenever their combined centre moves. */
function cluster(points: (QuadrantPoint & { n: string; px: number; py: number })[]) {
  const groups = points.map((p) => ({ cx: p.px, cy: p.py, items: [p] }));
  for (;;) {
    const i = groups.findIndex((a, i) => groups.some((b, j) => j > i && Math.hypot(a.cx - b.cx, a.cy - b.cy) < MARK_GAP));
    if (i < 0) return groups;
    const a = groups[i];
    const j = groups.findIndex((b, j) => j > i && Math.hypot(a.cx - b.cx, a.cy - b.cy) < MARK_GAP);
    const b = groups[j];
    const size = a.items.length + b.items.length;
    a.cx = (a.cx * a.items.length + b.cx * b.items.length) / size;
    a.cy = (a.cy * a.items.length + b.cy * b.items.length) / size;
    a.items.push(...b.items);
    groups.splice(j, 1);
  }
}

/** "3. Botany", or just the name for a point with no number. */
const named = (p: { n: string; label: string }) => (p.n ? `${p.n}. ${p.label}` : p.label);

const colourOf = (p: QuadrantPoint) => {
  const s = p.series ?? subjectSeries(p.subject);
  return s === undefined ? SERIES[0] : seriesColor(s);
};

/**
 * Four tinted cells with dark axes, numbered cyan dots and subject-coloured accent rings. Axis titles
 * stay horizontal. Long tags are nudged clear of nearby marks; touching points become one count when
 * they cannot sit safely side by side. Arrow keys walk the marks; "Show as table" lists every point.
 */
export function Quadrant({
  points,
  xLabel = "Share of NEET marks",
  yLabel = "Your accuracy",
  xUnit = "%",
  yUnit = "%",
  xDomain,
  yDomain,
  xSplit,
  ySplit,
  corners = CORNERS,
  label,
  table = true,
  className,
}: {
  points: QuadrantPoint[];
  xLabel?: string;
  yLabel?: string;
  xUnit?: string;
  yUnit?: string;
  xDomain?: Domain;
  yDomain?: Domain;
  /** Where the vertical midline sits; defaults to the middle of the x domain. */
  xSplit?: number;
  /** Where the horizontal midline sits; defaults to the middle of the y domain. */
  ySplit?: number;
  corners?: QuadrantCorners;
  /** Spoken summary; defaults to the count per corner and the names in the bottom-right one. */
  label?: string;
  /** Set false when the caller already shows the same points as a list or table. */
  table?: boolean;
  className?: string;
}) {
  const c = useChart();
  const source = points.map((p, i) => ({ ...p, n: String(p.tag ?? i + 1) }));
  const validPoints = source.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const xs = validPoints.map((p) => p.x);
  const ys = validPoints.map((p) => p.y);
  const xd = safeDomain(xDomain, xs.length ? nice(Math.min(0, ...xs), Math.max(...xs)) : [0, 100]);
  const yd = safeDomain(yDomain, yUnit === "%" || !ys.length ? [0, 100] : nice(Math.min(0, ...ys), Math.max(...ys)));
  const sx = typeof xSplit === "number" && Number.isFinite(xSplit) ? xSplit : (xd[0] + xd[1]) / 2;
  const sy = typeof ySplit === "number" && Number.isFinite(ySplit) ? ySplit : (yd[0] + yd[1]) / 2;
  const corner = (p: QuadrantPoint) =>
    !Number.isFinite(p.x) || !Number.isFinite(p.y)
      ? "Unavailable"
      : p.y >= sy ? (p.x >= sx ? corners.topRight : corners.topLeft) : p.x >= sx ? corners.bottomRight : corners.bottomLeft;
  const tick = (v: number, unit: string) => Number.isFinite(v) ? fmt(v, unit) : "—";
  const hasSubject = points.some((p) => p.subject);
  const tableData = {
    columns: ["#", "Topic", ...(hasSubject ? ["Subject"] : []), xLabel, yLabel, "Group"],
    rows: source.map((p) => [
      p.n,
      p.label,
      ...(hasSubject ? [p.subject ?? ""] : []),
      tick(p.x, xUnit),
      tick(p.y, yUnit),
      corner(p),
    ]),
  };
  if (!validPoints.length) {
    return (
      <div className={cn("min-w-0 space-y-2", className)}>
        <Empty />
        {table && <DataTable table={tableData} />}
      </div>
    );
  }

  const yTicks = [yd[0], sy, yd[1]];
  const left = Math.max(...yTicks.map((t) => textWidth(fmt(t, yUnit)))) + 10;
  const H = Math.round(Math.min(340, Math.max(220, c.w * 0.58)));
  const x0 = left;
  const x1 = Math.max(x0 + 40, c.w - PAD.right);
  const y0 = PAD.top;
  const y1 = H - PAD.bottom;
  const x = scale(xd, [x0, x1]);
  const y = scale(yd, [y1, y0]);
  const clampX = (v: number) => Math.min(x1 - R - 2, Math.max(x0 + R + 2, x(v)));
  const clampY = (v: number) => Math.min(y1 - R - 2, Math.max(y0 + R + 2, y(v)));

  const numbered = validPoints.map((p) => ({ ...p, px: clampX(p.x), py: clampY(p.y) }));
  const marks: Mark[] = cluster(numbered).map((g) => {
    const colours = new Set(g.items.map(colourOf));
    return {
      cx: g.cx,
      cy: g.cy,
      points: g.items,
      color: colours.size === 1 && g.items.length === 1 ? [...colours][0] : INK_900,
      text: g.items.length === 1 ? g.items[0].n : "",
      count: g.items.length > 1,
    };
  });
  // An isolated pair may share its spot at a 24 px separation, without creating another collision.
  for (const grouped of [...marks]) {
    if (grouped.points.length !== 2) continue;
    const pair: Mark[] = grouped.points.map((p, k) => ({
      cx: grouped.cx + (k ? 12 : -12),
      cy: grouped.cy,
      points: [p],
      color: colourOf(p),
      text: p.n,
      count: false,
    }));
    const free = pair.every((p) =>
      p.cx >= x0 + R + 2 && p.cx <= x1 - R - 2 &&
      marks.every((other) => other === grouped || Math.hypot(p.cx - other.cx, p.cy - other.cy) >= MARK_GAP),
    );
    if (free) marks.splice(marks.indexOf(grouped), 1, ...pair);
  }

  const dotBoxes: Box[] = marks.map((m) => {
    const r = R + 2;
    return { x0: m.cx - r, y0: m.cy - r, x1: m.cx + r, y1: m.cy + r };
  });

  // Corner names sit 8 px inside each corner, or beside the horizontal midline when dots (and so their
  // labels) crowd the corner; labels then keep clear of them where they can.
  const ym = y(sy);
  const xm = x(sx);
  const cornerSpots = [
    { text: corners.topLeft, tx: (x0 + xm) / 2, ty: [y0 + 18, ym - 20], width: xm - x0 - 12, tone: cornerTone(corners.topLeft, "deprioritize") },
    { text: corners.topRight, tx: (xm + x1) / 2, ty: [y0 + 18, ym - 20], width: x1 - xm - 12, tone: cornerTone(corners.topRight, "maintain") },
    { text: corners.bottomLeft, tx: (x0 + xm) / 2, ty: [ym + 18, y1 - 20], width: xm - x0 - 12, tone: cornerTone(corners.bottomLeft, "quick") },
    { text: corners.bottomRight, tx: (xm + x1) / 2, ty: [ym + 18, y1 - 20], width: x1 - xm - 12, tone: cornerTone(corners.bottomRight, "priority") },
  ];
  const cells = [
    { x: x0, y: y0, w: xm - x0 - 1.5, h: ym - y0 - 1.5 },
    { x: xm + 1.5, y: y0, w: x1 - xm - 1.5, h: ym - y0 - 1.5 },
    { x: x0, y: ym + 1.5, w: xm - x0 - 1.5, h: y1 - ym - 1.5 },
    { x: xm + 1.5, y: ym + 1.5, w: x1 - xm - 1.5, h: y1 - ym - 1.5 },
  ];
  const crowd = (b: Box) => {
    const near = { x0: b.x0 - 14, y0: b.y0 - 14, x1: b.x1 + 14, y1: b.y1 + 14 };
    return dotBoxes.reduce((n, d) => n + overlap(near, d), 0);
  };
  const cornerBoxes = cornerSpots.map(({ ty, ...b }) => {
    const width = Math.max(12, b.width);
    const w = Math.min(width, textWidth(b.text) * 1.06);
    const height = textWidth(b.text) <= width ? 12 : 26;
    const bx0 = b.tx - w / 2;
    const [edge, mid] = ty.map((t) => ({ ...b, ty: t, x0: bx0, x1: bx0 + w, y0: t - 10, y1: t - 10 + height }));
    return crowd(mid) < crowd(edge) ? mid : edge;
  });

  // Greedy label placement: try 8 spots around each dot and keep the one with the least overlap.
  const placed: Box[] = [];
  const labels = marks.map((m, i) => {
    if (m.count || m.text.length <= 2) return { x0: m.cx, y0: m.cy, x1: m.cx, y1: m.cy };
    const w = textWidth(m.text) + 2;
    const d = R + 4;
    const spots: [number, number][] = [
      [m.cx + d, m.cy - LABEL_H / 2],
      [m.cx - d - w, m.cy - LABEL_H / 2],
      [m.cx - w / 2, m.cy - d - LABEL_H],
      [m.cx - w / 2, m.cy + d],
      [m.cx + d - 2, m.cy - d - LABEL_H + 4],
      [m.cx - d - w + 2, m.cy - d - LABEL_H + 4],
      [m.cx + d - 2, m.cy + d - 4],
      [m.cx - d - w + 2, m.cy + d - 4],
    ];
    let best: Box | null = null;
    let bestCost = Infinity;
    for (const [bx, by] of spots) {
      const box = { x0: bx, y0: by, x1: bx + w, y1: by + LABEL_H };
      const outside = box.x0 < x0 - 2 || box.x1 > c.w || box.y0 < 0 || box.y1 > y1 + 2 ? 1e6 : 0;
      const cost =
        outside +
        placed.reduce((n, b) => n + overlap(box, b) * 4, 0) +
        dotBoxes.reduce((n, b, j) => n + (j === i ? 0 : overlap(box, b) * 3), 0) +
        // A corner name explains the chart, so covering one costs more than covering another label.
        cornerBoxes.reduce((n, b) => n + overlap(box, b) * 6, 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = box;
      }
      if (cost === 0) break;
    }
    placed.push(best!);
    return best!;
  });

  const groups = [corners.bottomRight, corners.topRight, corners.bottomLeft, corners.topLeft];
  const inGroup = (g: string) => validPoints.filter((p) => corner(p) === g);
  const spoken =
    label ??
    `${validPoints.length} points by ${xLabel.toLowerCase()} and ${yLabel.toLowerCase()}: ` +
      groups
        .map((g, k) => {
          const items = inGroup(g);
          return k === 0 && items.length ? `${g} ${items.map((p) => p.label).join(", ")}` : `${g} ${items.length}`;
        })
        .join("; ") +
      ".";

  const subjects = [
    ...new Map(
      validPoints
        .filter((p) => p.subject)
        .map((p) => [p.subject!, colourOf(p)] as const),
    ),
  ].map(([s, color]) => ({ label: s, color }));
  const hasCount = marks.some((m) => m.count);

  const xTicks = [xd[0], sx, xd[1]];

  return (
    <div className={cn("min-w-0 space-y-2", className)}>
      {(subjects.length > 1 || hasCount) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {subjects.length > 1 && <Legend items={subjects} shape="dot" />}
          {hasCount && (
            <p className="flex items-center gap-1.5 text-xs text-fg-muted">
              <span aria-hidden className="grid size-5 place-items-center rounded-full bg-secondary text-xs leading-none font-semibold text-secondary-foreground">
                +3
              </span>
              Several topics on one spot
            </p>
          )}
        </div>
      )}
      <p className="text-xs font-semibold text-fg-muted">{yLabel}</p>
      <Plot chart={c} h={H} label={spoken}>
        {cells.map((cell, i) => (
          <rect key={i} x={cell.x} y={cell.y} width={Math.max(0, cell.w)} height={Math.max(0, cell.h)} fill={cornerSpots[i].tone.fill} />
        ))}
        {/* Axis ticks preserve the supplied domains and split thresholds. */}
        {yTicks.map((t, k) => (
          <text key={`y${k}`} x={x0 - 6} y={y(t)} dy="0.32em" textAnchor="end" fill={MUTED}>
            {tick(t, yUnit)}
          </text>
        ))}
        {xTicks.map((t, k) => (
          <text
            key={`x${k}`}
            x={x(t)}
            y={y1 + 16}
            textAnchor={k === 0 ? "start" : k === 2 ? "end" : "middle"}
            fill={MUTED}
          >
            {tick(t, xUnit)}
          </text>
        ))}
        <line x1={x0} x2={x0} y1={y0} y2={y1} stroke={DEMO_QUADRANT.axis} strokeWidth={1.5} shapeRendering="crispEdges" />
        <line x1={x0} x2={x1} y1={y1} y2={y1} stroke={DEMO_QUADRANT.axis} strokeWidth={1.5} shapeRendering="crispEdges" />
        {/* Counts follow individual dots; corner labels follow all marks. */}
        {marks
          .map((m, i) => ({ m, i }))
          .sort((a, b) => Number(a.m.count) - Number(b.m.count))
          .map(({ m, i }) => {
          const first = m.points[0];
          const tip = m.count
            ? tipBody(`${m.points.length} topics`, [
                ...m.points.map((p): [string, string] => [named(p), `${tick(p.x, xUnit)}, ${tick(p.y, yUnit)}`]),
                ["Group", [...new Set(m.points.map(corner))].join(", ")],
              ])
            : tipBody(named(first), [
                ...(first.subject ? [["Subject", first.subject] as [string, string]] : []),
                [xLabel, tick(first.x, xUnit)],
                [yLabel, tick(first.y, yUnit)],
                ["Group", corner(first)],
              ]);
          const lb = labels[i];
          return (
            <g key={i} {...c.mark(tip, i)}>
              <circle cx={m.cx} cy={m.cy} r={HIT} fill="transparent" />
              <g style={{ filter: DEMO_QUADRANT.dotShadow }}>
                <circle cx={m.cx} cy={m.cy} r={R + 1.5} fill={SURFACE} stroke={m.color} strokeWidth={1.5} />
                {/* A count is drawn dark, unlike the cyan numbered dots, so it never reads as a rank. */}
                <circle cx={m.cx} cy={m.cy} r={R} fill={m.count ? token("secondary") : DEMO_QUADRANT.dot} stroke={SURFACE} strokeWidth={1} />
                <text
                  x={m.cx}
                  y={m.cy}
                  dy="0.34em"
                  textAnchor="middle"
                  fill={SURFACE}
                  fontWeight={700}
                  stroke={token("secondary")}
                  strokeWidth={1}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {m.count ? `+${m.points.length}` : m.text.length <= 2 ? m.text : first.n.length <= 2 ? first.n : ""}
                </text>
              </g>
              {!m.count && m.text.length > 2 && <text
                x={lb.x0 + 1}
                y={lb.y0 + LABEL_H / 2}
                dy="0.34em"
                fill={FG}
                fontWeight={600}
                stroke={SURFACE}
                strokeWidth={3}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {m.text}
              </text>}
            </g>
          );
        })}
        {cornerBoxes.map((b, i) => (
          <g key={i} fontWeight={700} pointerEvents="none">
            <rect
              x={b.x0 - 4}
              y={b.y0 - 2}
              width={b.x1 - b.x0 + 8}
              height={b.y1 - b.y0 + 4}
              rx={4}
              fill={SURFACE}
              fillOpacity={0.85}
            />
            <Text
              x={b.tx}
              y={b.ty}
              text={b.text}
              width={Math.max(12, b.width)}
              fill={b.tone.ink}
            />
          </g>
        ))}
      </Plot>
      <p className="text-center text-xs font-semibold text-fg-muted">{xLabel}</p>
      {table && <DataTable table={tableData} />}
    </div>
  );
}
