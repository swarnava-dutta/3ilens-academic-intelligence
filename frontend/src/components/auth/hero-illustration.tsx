"use client";

import { cn } from "@/lib/utils";
import { ART, ArtDefs, ArtFlow, ArtTexture, CardHead, VIEWBOX, useArtIds } from "./art";

/** The sheet's rows: the option marked (0 to 3, null when left blank) and the key's option. */
const ROWS: readonly { chosen: number | null; key: number }[] = [
  { chosen: 1, key: 1 },
  { chosen: 3, key: 3 },
  { chosen: 0, key: 2 },
  { chosen: null, key: 1 },
  { chosen: 2, key: 2 },
  { chosen: 1, key: 1 },
];

const OPTION_X = [74, 100, 126, 152] as const;

/** The report's subject marks (each under NEET's 180); the donut is drawn from them. */
const SUBJECTS = [
  { name: "Physics", marks: 162, color: "var(--color-series-1)" },
  { name: "Chemistry", marks: 158, color: "var(--color-series-2)" },
  { name: "Botany", marks: 150, color: "var(--color-series-3)" },
  { name: "Zoology", marks: 142, color: "var(--color-series-4)" },
] as const;

const SCORE = SUBJECTS.reduce((sum, subject) => sum + subject.marks, 0);
/** The gap between donut segments, in marks. */
const DONUT_GAP = 8;

const PLAN = [
  { label: "Optics", gain: "+12" },
  { label: "Bonding", gain: "+9" },
  { label: "Genetics", gain: "+7" },
] as const;

const SHEET = "M24 50a14 14 0 0 1 14-14h156a14 14 0 0 1 14 14v272a14 14 0 0 1-14 14H38a14 14 0 0 1-14-14z";

/**
 * The student scene of the signed-out pages: a marked answer sheet, the report it becomes (a subject
 * donut with its legend) and the ranked study plan, joined by dotted arrows. Decorative; the text
 * beside it carries the meaning.
 */
export function HeroIllustration({ className }: { className?: string }) {
  const ids = useArtIds();

  return (
    <svg viewBox={VIEWBOX} aria-hidden="true" focusable="false" className={cn("block select-none", className)}>
      <ArtDefs ids={ids} />
      <ArtTexture ids={ids} ringAt={[318, 222]} />
      <ArtFlow
        ids={ids}
        paths={[
          { d: "M198 26C258 2 304 42 306 108", from: [198, 26] },
          { d: "M458 196C500 212 508 262 482 290", from: [458, 196] },
        ]}
      />

      {/* The answer sheet, tilted, with a marking chip and graded OMR rows. */}
      <g>
        <g transform="rotate(-6 116 186)">
          <path d={SHEET} fill="var(--color-surface)" filter={`url(#${ids.shadow})`} />
          <path d="M24 50a14 14 0 0 1 14-14h156a14 14 0 0 1 14 14v34H24z" fill="var(--color-sunken)" />
          <rect x="40" y="52" width="72" height="8" rx="4" fill="var(--color-seq-2)" />
          <rect x="40" y="66" width="46" height="6" rx="3" fill="var(--color-seq-2)" opacity="0.65" />
          <rect x="132" y="49" width="62" height="22" rx="11" fill="var(--color-ink-900)" />
          <text x="163" y="64.3" textAnchor="middle" fontSize="12" fontWeight="700">
            <tspan fill="var(--color-mint)">+4</tspan>
            <tspan fill="var(--color-on-ink-muted)" opacity="0.7"> / </tspan>
            <tspan fill="var(--color-answer-wrong)">−1</tspan>
          </text>

          {ROWS.map((row, index) => {
            const cy = 116 + index * 31;
            const right = row.chosen === row.key;
            return (
              <g key={cy}>
                <text x="46" y={cy + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--color-muted)">
                  {index + 1}
                </text>
                {OPTION_X.map((cx, option) => {
                  const chosen = row.chosen === option;
                  const fill = chosen ? (right ? "var(--color-answer-right)" : "var(--color-answer-wrong)") : "var(--color-surface)";
                  return (
                    <circle
                      key={cx}
                      cx={cx}
                      cy={cy}
                      r="8"
                      fill={fill}
                      stroke={chosen ? fill : ART.bubbleEdge}
                      strokeWidth="1.3"
                    />
                  );
                })}
                {row.chosen !== null && !right ? (
                  <circle cx={OPTION_X[row.key]} cy={cy} r="11" fill="none" stroke="var(--color-answer-right)" strokeWidth="1.5" strokeDasharray="2.6 2.4" />
                ) : null}
                <g fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  {row.chosen === null ? (
                    <path d={`M175 ${cy}h9`} stroke="var(--color-answer-blank)" />
                  ) : right ? (
                    <path d={`M174.5 ${cy}l3.5 3.8 7-7.6`} stroke="var(--color-answer-right)" />
                  ) : (
                    <path d={`M175.5 ${cy - 4}l8 8m0-8-8 8`} stroke="var(--color-answer-wrong)" />
                  )}
                </g>
              </g>
            );
          })}
          <path d="M38 300h156" stroke="var(--color-line-soft)" strokeWidth="1.2" />
          <text x="40" y="322" fontSize="11" fontWeight="600" fill="var(--color-muted)">
            Score
          </text>
          <text x="76" y="322.5" fontSize="13" fontWeight="800" fill="var(--color-ink)">
            +15
          </text>
        </g>
      </g>

      {/* The report: a subject donut with the score, and its legend. */}
      <g>
        <rect x="206" y="116" width="248" height="198" rx="16" fill={`url(#${ids.kpi})`} filter={`url(#${ids.shadow})`} />
        <CardHead x={206} y={116} width={248} title="Report">
          <g fill="var(--color-kpi-icon)">
            <rect x="225.5" y="140.5" width="2.6" height="5" rx="1" />
            <rect x="229.5" y="137.5" width="2.6" height="8" rx="1" />
            <rect x="233.5" y="134.5" width="2.6" height="11" rx="1" />
          </g>
        </CardHead>
        <rect x="380" y="130" width="60" height="20" rx="10" fill="var(--color-ok-50)" />
        <text x="410" y="144" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-ok-600)">
          Checked
        </text>

        <g transform="rotate(-90 267 234)" fill="none" strokeWidth="13">
          <circle cx="267" cy="234" r="40" stroke="var(--color-line-soft)" />
          {SUBJECTS.map((subject, index) => {
            const start = SUBJECTS.slice(0, index).reduce((sum, item) => sum + item.marks, 0);
            return (
              <circle
                key={subject.name}
                cx="267"
                cy="234"
                r="40"
                pathLength={SCORE}
                stroke={subject.color}
                strokeDasharray={`${subject.marks - DONUT_GAP} ${SCORE - subject.marks + DONUT_GAP}`}
                strokeDashoffset={-start}
              />
            );
          })}
        </g>
        <text x="267" y="235" textAnchor="middle" fontSize="22" fontWeight="800" letterSpacing="-0.8" fill="var(--color-ink)">
          {SCORE}
        </text>
        <text x="267" y="251" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--color-muted)">
          /720
        </text>

        {SUBJECTS.map((subject, index) => {
          const cy = 201 + index * 22;
          return (
            <g key={subject.name}>
              <circle cx="334" cy={cy} r="4" fill={subject.color} />
              <text x="344" y={cy + 4.2} fontSize="12" fontWeight="600" fill="var(--color-ink)">
                {subject.name}
              </text>
              <text x="440" y={cy + 4.2} textAnchor="end" fontSize="12" fontWeight="700" fill="var(--color-ink)">
                {subject.marks}
              </text>
            </g>
          );
        })}
      </g>

      {/* The study plan: three ranked chapters with the marks each would add. */}
      <g>
        <rect x="322" y="300" width="178" height="128" rx="14" fill={`url(#${ids.plan})`} filter={`url(#${ids.shadow})`} />
        <circle cx="344" cy="321" r="10" fill="var(--color-ok-50)" />
        <path d="M339.5 321l3 3.2 6-6.4" fill="none" stroke="var(--color-ok-600)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <text x="360" y="325.5" fontSize="12.5" fontWeight="700" fill="var(--color-ink)">
          Study plan
        </text>
        <path d="M334 340h152" stroke="var(--color-line-soft)" strokeWidth="1.2" />
        {PLAN.map((item, index) => {
          const cy = 358 + index * 24;
          return (
            <g key={item.label}>
              <circle cx="344" cy={cy} r="9" fill={ART.rank} />
              <text x="344" y={cy + 3.9} textAnchor="middle" fontSize="11" fontWeight="800" fill={ART.rankText}>
                {index + 1}
              </text>
              <text x="360" y={cy + 4.4} fontSize="12.5" fontWeight="600" fill="var(--color-ink)">
                {item.label}
              </text>
              <rect x="444" y={cy - 9} width="42" height="18" rx="9" fill="var(--color-ok-50)" />
              <text x="465" y={cy + 3.9} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-ok-600)">
                {item.gain}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
