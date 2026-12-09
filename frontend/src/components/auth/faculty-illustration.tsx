"use client";

import { cn } from "@/lib/utils";
import { ART, ArtDefs, ArtFlow, ArtPill, ArtTexture, CardHead, VIEWBOX, useArtIds } from "./art";

/** The top sheet's rows: the option marked (0 to 3, null when left blank) and the key's option. */
const ROWS: readonly { chosen: number | null; key: number }[] = [
  { chosen: 1, key: 1 },
  { chosen: 3, key: 3 },
  { chosen: 0, key: 2 },
  { chosen: 2, key: 2 },
  { chosen: null, key: 1 },
  { chosen: 1, key: 1 },
];

const OPTION_X = [58, 81, 104, 127] as const;

const SHEET = "M20 62a14 14 0 0 1 14-14h128a14 14 0 0 1 14 14v240a14 14 0 0 1-14 14H34a14 14 0 0 1-14-14z";

const QUEUE = [
  { initials: "AM", name: "Aarav M.", status: "Graded", tone: "ok", width: 58 },
  { initials: "DK", name: "Diya K.", status: "Held", tone: "warn", width: 44 },
  { initials: "KS", name: "Kabir S.", status: "Released", tone: "strong", width: 70 },
  { initials: "IR", name: "Isha R.", status: "Graded", tone: "ok", width: 58 },
] as const;

/** The grading queue card's left edge; it overlaps the right edge of the sheet stack. */
const QX = 176;

/** Class accuracy by chapter, each bar in its subject's colour. */
const CHAPTERS = [
  { name: "Optics", accuracy: 42, color: "var(--color-series-1)" },
  { name: "Bonding", accuracy: 51, color: "var(--color-series-2)" },
  { name: "Genetics", accuracy: 63, color: "var(--color-series-3)" },
  { name: "Physiology", accuracy: 76, color: "var(--color-series-4)" },
] as const;

const BAR_X = 240;
const BAR_W = 136;

/**
 * The faculty scene: a batch of marked answer sheets, the grading queue they join (each sheet graded,
 * held for review or released) and the class picture they add up to (chapter accuracy and what to
 * re-teach first), joined by dotted arrows. Decorative; the text beside it carries the meaning.
 */
export function FacultyIllustration({ className }: { className?: string }) {
  const ids = useArtIds();

  return (
    <svg viewBox={VIEWBOX} aria-hidden="true" focusable="false" className={cn("block select-none", className)}>
      <ArtDefs ids={ids} />
      <ArtTexture ids={ids} ringAt={[300, 196]} />
      <ArtFlow
        ids={ids}
        paths={[
          { d: "M186 30C240 6 290 22 296 56", from: [186, 30] },
          { d: "M424 150C472 166 492 214 478 252", from: [424, 150] },
        ]}
      />

      {/* The batch: two sheets behind a marked one, tilted. */}
      <g transform="translate(8 0)">
        <g filter={`url(#${ids.shadow})`}>
          <path d={SHEET} transform="rotate(-14 98 182) translate(4 6)" fill="var(--color-seq-2)" />
          <path d={SHEET} transform="rotate(1 98 182) translate(8 -4)" fill="var(--color-seq-1)" />
        </g>
        <g transform="rotate(-7 98 182)">
          <path d={SHEET} fill="var(--color-surface)" filter={`url(#${ids.shadow})`} />
          <path d="M20 62a14 14 0 0 1 14-14h128a14 14 0 0 1 14 14v34H20z" fill="var(--color-sunken)" />
          <text x="34" y="70" fontSize="13" fontWeight="800" fill="var(--color-ink)">
            NEET-A
          </text>
          <text x="34" y="86" fontSize="11" fontWeight="600" fill="var(--color-muted)">
            32 sheets
          </text>
          <rect x="112" y="61" width="50" height="22" rx="11" fill="var(--color-ink-900)" />
          <path d="M120.5 72l3 3 5.5-6" fill="none" stroke="var(--color-mint)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <text x="133" y="76.2" fontSize="12" fontWeight="700" fill="var(--color-surface)">
            Key
          </text>

          {ROWS.map((row, index) => {
            const cy = 120 + index * 28;
            const right = row.chosen === row.key;
            return (
              <g key={cy}>
                <text x="35" y={cy + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--color-muted)">
                  {index + 1}
                </text>
                {OPTION_X.map((cx, option) => {
                  const chosen = row.chosen === option;
                  const fill = chosen ? (right ? "var(--color-answer-right)" : "var(--color-answer-wrong)") : "var(--color-surface)";
                  return (
                    <circle key={cx} cx={cx} cy={cy} r="7.5" fill={fill} stroke={chosen ? fill : ART.bubbleEdge} strokeWidth="1.3" />
                  );
                })}
                <g fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  {row.chosen === null ? (
                    <path d={`M148 ${cy}h9`} stroke="var(--color-answer-blank)" />
                  ) : right ? (
                    <path d={`M147.5 ${cy}l3.5 3.8 7-7.6`} stroke="var(--color-answer-right)" />
                  ) : (
                    <path d={`M148.5 ${cy - 4}l8 8m0-8-8 8`} stroke="var(--color-answer-wrong)" />
                  )}
                </g>
              </g>
            );
          })}
          <path d="M34 284h128" stroke="var(--color-line-soft)" strokeWidth="1.2" />
          <text x="34" y="303" fontSize="11" fontWeight="600" fill="var(--color-muted)">
            Graded
          </text>
          <text x="162" y="303.5" textAnchor="end" fontSize="13" fontWeight="800" fill="var(--color-ink)">
            28 / 32
          </text>
        </g>
      </g>

      {/* The grading queue: each sheet graded, held for a teacher's check, or released. */}
      <g>
        <rect x={QX} y="64" width="240" height="180" rx="16" fill={`url(#${ids.kpi})`} filter={`url(#${ids.shadow})`} />
        <CardHead x={QX} y={64} width={240} title="Grading Queue">
          <g
            transform={`translate(${QX - 192} 0)`}
            fill="none"
            stroke="var(--color-kpi-icon)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M210.5 84.5l1.8 1.8 3.4-3.4M210.5 91.5l1.8 1.8 3.4-3.4" />
            <path d="M219 85h4.5M219 92h4.5" />
          </g>
        </CardHead>
        <text x={QX + 226} y="92.5" textAnchor="end" fontSize="11" fontWeight="600" fill="var(--color-muted)">
          Test 6
        </text>
        {QUEUE.map((row, index) => {
          const cy = 132 + index * 30;
          return (
            <g key={row.name}>
              <circle cx={QX + 24} cy={cy} r="12" fill="var(--color-seq-2)" />
              <text x={QX + 24} y={cy + 3.9} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-ink-800)">
                {row.initials}
              </text>
              <text x={QX + 44} y={cy + 4.2} fontSize="12" fontWeight="600" fill="var(--color-ink)">
                {row.name}
              </text>
              <ArtPill right={QX + 226} cy={cy} width={row.width} tone={row.tone}>
                {row.status}
              </ArtPill>
            </g>
          );
        })}
      </g>

      {/* The class: chapter accuracy in subject colours, and the chapters to re-teach first. */}
      <g>
        <rect x="226" y="262" width="280" height="170" rx="16" fill={`url(#${ids.plan})`} filter={`url(#${ids.shadow})`} />
        <CardHead x={226} y={262} width={280} title="NEET-A · Chapter Accuracy">
          <g fill="var(--color-kpi-icon)">
            <rect x="245" y="279.5" width="12" height="2.6" rx="1.3" />
            <rect x="245" y="284.7" width="8" height="2.6" rx="1.3" />
            <rect x="245" y="289.9" width="10.5" height="2.6" rx="1.3" />
          </g>
        </CardHead>
        {CHAPTERS.map((chapter, index) => {
          const y = 328 + index * 26;
          return (
            <g key={chapter.name}>
              <text x={BAR_X} y={y} fontSize="12" fontWeight="600" fill="var(--color-ink)">
                {chapter.name}
              </text>
              <text x={BAR_X + BAR_W} y={y} textAnchor="end" fontSize="12" fontWeight="700" fill="var(--color-ink)">
                {chapter.accuracy}%
              </text>
              <rect x={BAR_X} y={y + 5} width={BAR_W} height="6" rx="3" fill="var(--color-line-soft)" />
              <rect x={BAR_X} y={y + 5} width={(BAR_W * chapter.accuracy) / 100} height="6" rx="3" fill={chapter.color} />
            </g>
          );
        })}
        <path d="M392 318v98" stroke="var(--color-line-soft)" strokeWidth="1.2" />
        <text x="404" y="328" fontSize="11" fontWeight="700" fill="var(--color-muted)">
          Re-teach first
        </text>
        {CHAPTERS.slice(0, 3).map((chapter, index) => {
          const cy = 350 + index * 26;
          return (
            <g key={chapter.name}>
              <circle cx="413" cy={cy} r="9" fill={ART.rank} />
              <text x="413" y={cy + 3.9} textAnchor="middle" fontSize="11" fontWeight="800" fill={ART.rankText}>
                {index + 1}
              </text>
              <text x="428" y={cy + 4.2} fontSize="12" fontWeight="600" fill="var(--color-ink)">
                {chapter.name}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
