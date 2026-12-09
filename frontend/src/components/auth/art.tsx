"use client";

import { useId, type ReactNode } from "react";

/**
 * The shared pieces of the showcase scenes (hero-illustration.tsx for students, faculty-illustration
 * and owner-illustration): the same 536 x 440 canvas, soft-shadowed white cards, a faint dot grid that
 * fades out, rings behind the middle card and dotted cyan arrows between the cards. Theme colours only.
 */

export const VIEWBOX = "-16 0 536 440";

/** Theme colours the scenes read beyond the plain tokens: card shadow, bubble edge, tints, rank chip. */
export const ART = {
  shadow: "var(--color-slate-950)",
  bubbleEdge: "var(--color-slate-300)",
  kpiTint: "var(--color-accent-50)",
  planTint: "var(--color-sunken)",
  rank: "var(--color-plan-rank)",
  rankText: "var(--color-plan-rank-foreground)",
  flow: "var(--color-ring-on-ink)",
  /** A blue tint one step past accent-50, so an info pill still shows on a card that fades to accent-50. */
  infoTint: "color-mix(in srgb, var(--color-accent-500) 14%, var(--color-accent-50))",
} as const;

export interface ArtIds {
  shadow: string;
  kpi: string;
  plan: string;
  dots: string;
  fade: string;
  fadeMask: string;
  arrow: string;
}

/**
 * SVG ids unique to one copy of a scene: the shell renders its panel in three places, so each copy
 * needs its own (a client component, since a server component's useId would repeat for all three).
 */
export function useArtIds(): ArtIds {
  const id = useId().replace(/[^a-zA-Z0-9-]/g, "");
  return {
    shadow: `${id}-shadow`,
    kpi: `${id}-kpi`,
    plan: `${id}-plan`,
    dots: `${id}-dots`,
    fade: `${id}-fade`,
    fadeMask: `${id}-fade-mask`,
    arrow: `${id}-arrow`,
  };
}

/** The card shadow, the two card tints, the dot grid with its fade, and the arrowhead. */
export function ArtDefs({ ids, fadeAt = [0.58, 0.52] }: { ids: ArtIds; fadeAt?: readonly [number, number] }) {
  return (
    <defs>
      <filter id={ids.shadow} x="-30%" y="-25%" width="160%" height="175%" colorInterpolationFilters="sRGB">
        <feDropShadow dx="0" dy="18" stdDeviation="16" floodColor={ART.shadow} floodOpacity="0.6" />
      </filter>
      <linearGradient id={ids.kpi} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="var(--color-surface)" />
        <stop offset="1" stopColor={ART.kpiTint} />
      </linearGradient>
      <linearGradient id={ids.plan} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={ART.planTint} />
        <stop offset="0.45" stopColor="var(--color-surface)" />
      </linearGradient>
      <pattern id={ids.dots} width="18" height="18" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1.1" fill="var(--color-surface)" />
      </pattern>
      <radialGradient id={ids.fade} cx={fadeAt[0]} cy={fadeAt[1]} r="0.55">
        <stop offset="0" stopColor="var(--color-surface)" stopOpacity="1" />
        <stop offset="1" stopColor="var(--color-surface)" stopOpacity="0" />
      </radialGradient>
      <mask id={ids.fadeMask}>
        <rect x="-16" width="536" height="440" fill={`url(#${ids.fade})`} />
      </mask>
      <marker
        id={ids.arrow}
        viewBox="0 0 12 12"
        refX="8"
        refY="6"
        markerWidth="12"
        markerHeight="12"
        markerUnits="userSpaceOnUse"
        orient="auto"
      >
        <path d="M3.5 2 8.5 6 3.5 10" fill="none" stroke={ART.flow} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </marker>
    </defs>
  );
}

/** The faint dot grid (fading out from the middle) and three rings around `ringAt`. */
export function ArtTexture({ ids, ringAt }: { ids: ArtIds; ringAt: readonly [number, number] }) {
  const [cx, cy] = ringAt;
  return (
    <>
      <rect x="-16" width="536" height="440" fill={`url(#${ids.dots})`} opacity="0.22" mask={`url(#${ids.fadeMask})`} />
      <g fill="none" stroke="var(--color-surface)" strokeOpacity="0.06">
        <circle cx={cx} cy={cy} r="96" />
        <circle cx={cx} cy={cy} r="156" />
        <circle cx={cx} cy={cy} r="216" />
      </g>
    </>
  );
}

/** Dotted cyan arrows between the cards; each path starts with a dot at its first point. */
export function ArtFlow({ ids, paths }: { ids: ArtIds; paths: readonly { d: string; from: readonly [number, number] }[] }) {
  return (
    <>
      <g fill="none" stroke={ART.flow} strokeWidth="2.4" strokeLinecap="round" strokeDasharray="0.01 8" strokeOpacity="0.8">
        {paths.map((path) => (
          <path key={path.d} d={path.d} markerEnd={`url(#${ids.arrow})`} />
        ))}
      </g>
      <g fill={ART.flow}>
        {paths.map((path) => (
          <circle key={path.d} cx={path.from[0]} cy={path.from[1]} r="3.2" />
        ))}
      </g>
    </>
  );
}

/** A card's title row: a tinted icon disc, the title, and a hairline under them. */
export function CardHead({
  x,
  y,
  width,
  title,
  tint = "var(--color-accent-50)",
  children,
}: {
  /** The card's left edge and top. */
  x: number;
  y: number;
  width: number;
  title: string;
  tint?: string;
  /** The icon, drawn around (x + 25, y + 24). */
  children: ReactNode;
}) {
  return (
    <g>
      <circle cx={x + 25} cy={y + 24} r="11" fill={tint} />
      {children}
      <text x={x + 42} y={y + 28.5} fontSize="12.5" fontWeight="700" fill="var(--color-ink)">
        {title}
      </text>
      <path d={`M${x + 14} ${y + 44}h${width - 28}`} stroke="var(--color-line-soft)" strokeWidth="1.2" />
    </g>
  );
}

const PILL_TONES = {
  ok: { fill: "var(--color-ok-50)", text: "var(--color-ok-600)" },
  warn: { fill: "var(--color-warn-50)", text: "var(--color-warn-700)" },
  info: { fill: ART.infoTint, text: "var(--color-accent-800)" },
  /** The final state (a released report): navy like the "Key" chip. */
  strong: { fill: "var(--color-ink-900)", text: "var(--color-surface)" },
} as const;

/** A status pill, 20 units tall, centred on `cy`, ending at `right`. */
export function ArtPill({
  right,
  cy,
  width,
  tone,
  children,
}: {
  right: number;
  cy: number;
  width: number;
  tone: keyof typeof PILL_TONES;
  children: string;
}) {
  const colours = PILL_TONES[tone];
  return (
    <g>
      <rect x={right - width} y={cy - 10} width={width} height="20" rx="10" fill={colours.fill} />
      <text x={right - width / 2} y={cy + 4.2} textAnchor="middle" fontSize="12" fontWeight="700" fill={colours.text}>
        {children}
      </text>
    </g>
  );
}
