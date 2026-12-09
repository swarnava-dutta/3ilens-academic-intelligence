"use client";

import { cn } from "@/lib/utils";
import { ArtDefs, ArtFlow, ArtPill, ArtTexture, CardHead, VIEWBOX, useArtIds } from "./art";

/** The owner dashboard's summary band, in short (Students graded, Average score, Students at risk). */
const KPIS = [
  { label: "Graded", value: "412" },
  { label: "Average", value: "61%" },
  { label: "At risk", value: "9" },
] as const;

/** The average score over the last five tests, rising. */
const TREND = [52, 55, 54, 58, 61] as const;
const TREND_X = [26, 93, 160, 227, 292] as const;
const TREND_BASE = 228;
const trendY = (value: number) => TREND_BASE - (value - 51) * 4.2;

/** Reports each teacher released and the median hours from grading to release; bars in subject colours. */
const FACULTY = [
  { initials: "AR", name: "A. Rao", released: 48, hours: "6 h", color: "var(--color-series-1)" },
  { initials: "SI", name: "S. Iyer", released: 37, hours: "9 h", color: "var(--color-series-2)" },
  { initials: "MK", name: "M. Khan", released: 21, hours: "14 h", color: "var(--color-series-4)" },
] as const;
const RELEASED = FACULTY.reduce((sum, person) => sum + person.released, 0);

const BATCHES = [
  { name: "NEET-A", average: "Avg 66%", status: "On track", tone: "ok", width: 68 },
  { name: "NEET-B", average: "Avg 62%", status: "On track", tone: "ok", width: 68 },
  { name: "NEET-C", average: "Avg 55%", status: "Behind", tone: "warn", width: 58 },
] as const;

/** The faculty card: left edge, top, width, and where its text and bars start and end. */
const FX = 320;
const FY = 64;
const FW = 178;
const TEXT_X = FX + 42;
const TEXT_END = FX + FW - 14;
const HOURS_W = 36;
const BAR_W = TEXT_END - HOURS_W - 8 - TEXT_X;

/** The batches card. */
const BX = 160;
const BY = 284;
const BW = 300;

/**
 * The institute owner scene: the institute summary (three KPI tiles and the average score rising test
 * by test) with what it opens onto, each teacher's released reports and turnaround and the batches'
 * standing, joined by dotted arrows. Decorative; the text beside it carries the meaning.
 */
export function OwnerIllustration({ className }: { className?: string }) {
  const ids = useArtIds();
  const area = `${ids.kpi}-area`;
  const points = TREND.map((value, index) => `${TREND_X[index]} ${trendY(value)}`);

  return (
    <svg viewBox={VIEWBOX} aria-hidden="true" focusable="false" className={cn("block select-none", className)}>
      <ArtDefs ids={ids} />
      <defs>
        <linearGradient id={area} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-series-1)" stopOpacity="0.22" />
          <stop offset="1" stopColor="var(--color-series-1)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ArtTexture ids={ids} ringAt={[258, 224]} />
      <ArtFlow
        ids={ids}
        paths={[
          { d: "M296 14C356 -2 414 18 420 56", from: [296, 14] },
          { d: "M92 262C92 316 112 352 151 358", from: [92, 262] },
        ]}
      />

      {/* The summary: three KPI tiles and the average-score trend. */}
      <g>
        <rect x="8" y="26" width="300" height="222" rx="16" fill="var(--color-surface)" filter={`url(#${ids.shadow})`} />
        <CardHead x={8} y={26} width={300} title="Institute Summary">
          <g fill="var(--color-kpi-icon)">
            <rect x="27.5" y="43.5" width="11" height="13" rx="1.5" fill="none" stroke="var(--color-kpi-icon)" strokeWidth="1.6" />
            <rect x="30" y="46.4" width="2" height="2" />
            <rect x="34" y="46.4" width="2" height="2" />
            <rect x="30" y="50" width="2" height="2" />
            <rect x="34" y="50" width="2" height="2" />
            <rect x="32" y="53.5" width="2" height="3" />
          </g>
        </CardHead>
        {KPIS.map((kpi, index) => {
          const x = 18 + index * 96;
          return (
            <g key={kpi.label}>
              <rect x={x} y="82" width="88" height="58" rx="10" fill={`url(#${ids.kpi})`} stroke="var(--color-line)" />
              <text x={x + 10} y="101" fontSize="12" fontWeight="600" fill="var(--color-muted)">
                {kpi.label}
              </text>
              <text x={x + 10} y="128" fontSize="21" fontWeight="800" letterSpacing="-0.6" fill="var(--color-ink)">
                {kpi.value}
              </text>
            </g>
          );
        })}

        <text x="20" y="166" fontSize="12" fontWeight="600" fill="var(--color-muted)">
          Average score · last 5 tests
        </text>
        <ArtPill right={296} cy={162} width={34} tone="ok">
          +9
        </ArtPill>
        <g stroke="var(--color-line-soft)" strokeWidth="1.2" strokeDasharray="3 4">
          <path d="M20 186h276" />
          <path d="M20 207h276" />
          <path d={`M20 ${TREND_BASE}h276`} />
        </g>
        <path d={`M${points.join("L")}L${TREND_X[4]} ${TREND_BASE}L${TREND_X[0]} ${TREND_BASE}z`} fill={`url(#${area})`} />
        <path d={`M${points.join("L")}`} fill="none" stroke="var(--color-series-1)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        {TREND.map((value, index) => {
          const last = index === TREND.length - 1;
          return (
            <circle
              key={TREND_X[index]}
              cx={TREND_X[index]}
              cy={trendY(value)}
              r={last ? 5 : 4}
              fill={last ? "var(--color-series-1)" : "var(--color-surface)"}
              stroke={last ? "var(--color-surface)" : "var(--color-series-1)"}
              strokeWidth="2"
            />
          );
        })}
      </g>

      {/* Faculty turnaround: reports each teacher released (the bar is their share) and the median hours to release. */}
      <g>
        <rect x={FX} y={FY} width={FW} height="196" rx="16" fill={`url(#${ids.kpi})`} filter={`url(#${ids.shadow})`} />
        <CardHead x={FX} y={FY} width={FW} title="Faculty Turnaround">
          <g fill="none" stroke="var(--color-kpi-icon)" strokeWidth="1.6" strokeLinecap="round">
            <circle cx={FX + 22} cy={FY + 20.6} r="2.6" />
            <path d={`M${FX + 16.5} ${FY + 30.5}c0-3.2 2.5-5.4 5.5-5.4s5.5 2.2 5.5 5.4`} />
            <circle cx={FX + 29.6} cy={FY + 20.2} r="2.2" />
            <path d={`M${FX + 29.6} ${FY + 24.8}c2.5.2 4.3 2.2 4.3 5`} />
          </g>
        </CardHead>
        {FACULTY.map((person, index) => {
          const y = FY + 70 + index * 44;
          return (
            <g key={person.name}>
              <circle cx={FX + 24} cy={y + 8.5} r="12" fill="var(--color-seq-2)" />
              <text x={FX + 24} y={y + 12.4} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-ink-800)">
                {person.initials}
              </text>
              <text x={TEXT_X} y={y} fontSize="13" fontWeight="600" fill="var(--color-ink)">
                {person.name}
              </text>
              <text x={TEXT_END} y={y} textAnchor="end" fontSize="12" fontWeight="600" fill="var(--color-muted)">
                {person.released} released
              </text>
              <rect x={TEXT_X} y={y + 13} width={BAR_W} height="6" rx="3" fill="var(--color-line-soft)" />
              <rect x={TEXT_X} y={y + 13} width={(BAR_W * person.released) / RELEASED} height="6" rx="3" fill={person.color} />
              <ArtPill right={TEXT_END} cy={y + 16} width={HOURS_W} tone="info">
                {person.hours}
              </ArtPill>
            </g>
          );
        })}
      </g>

      {/* The batches, each on track or behind. */}
      <g>
        <rect x={BX} y={BY} width={BW} height="148" rx="16" fill={`url(#${ids.plan})`} filter={`url(#${ids.shadow})`} />
        <CardHead x={BX} y={BY} width={BW} title="Batches">
          <g fill="none" stroke="var(--color-kpi-icon)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d={`M${BX + 18} ${BY + 22.5}l7-3.5 7 3.5-7 3.5z`} />
            <path d={`M${BX + 18} ${BY + 26.5}l7 3.5 7-3.5`} />
          </g>
        </CardHead>
        {BATCHES.map((batch, index) => {
          const cy = BY + 68 + index * 27;
          return (
            <g key={batch.name}>
              {index > 0 ? <path d={`M${BX + 14} ${cy - 13.5}h${BW - 28}`} stroke="var(--color-line-soft)" strokeWidth="1" /> : null}
              <text x={BX + 16} y={cy + 4.5} fontSize="13" fontWeight="700" fill="var(--color-ink)">
                {batch.name}
              </text>
              <text x={BX + 88} y={cy + 4.5} fontSize="13" fontWeight="600" fill="var(--color-muted)">
                {batch.average}
              </text>
              <ArtPill right={BX + BW - 16} cy={cy} width={batch.width} tone={batch.tone}>
                {batch.status}
              </ArtPill>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
