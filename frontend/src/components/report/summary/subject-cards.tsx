"use client";

import { Star } from "lucide-react";
import type { CSSProperties } from "react";
import { Progress } from "@/components/ui";
import { URGENCY_LABELS } from "@/components/shared/urgency-badge";
import type { Result, SubjectDiagnosis, SubjectRollup } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtMarks, fmtPct1, slug } from "../format";
import { scrollMargin } from "../section-nav";
import { BandChip } from "./band-chip";
import { subjectColor } from "./focus-list";
import { BLANK_FILL, COLOR, WRONG_HATCH, numeric } from "./tokens";

const DIAGNOSIS: Record<SubjectDiagnosis, string> = {
  skipping: "Mostly skipped",
  wrong_answers: "Mostly wrong answers",
  mixed: "Skipped and wrong",
  solid: "Solid",
};

type Segment = { key: string; n: number; label: string; style: CSSProperties; glyph?: boolean };

/**
 * Segment looks in the answer-outcome colours: right solid, wrong hatched, blank a light tint with an
 * edge, bonus light blue with a star, partial amber.
 */
export const SEGMENT_STYLE = {
  right: { background: COLOR.right },
  wrong: { backgroundImage: WRONG_HATCH },
  blank: { background: BLANK_FILL, boxShadow: `inset 0 0 0 1.5px ${COLOR.blankBorder}` },
  bonus: { background: COLOR.bonus },
  partial: { background: "var(--color-warn-500)" },
} satisfies Record<string, CSSProperties>;

/** Small swatch matching a segment, for the counts line (the words carry the meaning). */
export function Swatch({ kind, className }: { kind: keyof typeof SEGMENT_STYLE; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("relative inline-grid size-2.5 shrink-0 place-items-center rounded-[2px] align-[-1px] [print-color-adjust:exact]", className)}
      style={SEGMENT_STYLE[kind]}
    >
      {kind === "bonus" ? <Star className="size-2 fill-heading text-heading" strokeWidth={1.75} /> : null}
    </span>
  );
}

function segments(row: SubjectRollup, mcq: boolean): Segment[] {
  if (!mcq) {
    return [
      { key: "full", n: row.full, label: "full", style: SEGMENT_STYLE.right },
      { key: "partial", n: row.partial, label: "partial", style: SEGMENT_STYLE.partial },
      { key: "zero", n: row.zero, label: "zero", style: SEGMENT_STYLE.wrong },
      { key: "blank", n: row.blank, label: "blank", style: SEGMENT_STYLE.blank },
    ];
  }
  return [
    { key: "right", n: row.right ?? 0, label: "right", style: SEGMENT_STYLE.right },
    { key: "wrong", n: row.wrong ?? 0, label: "wrong", style: SEGMENT_STYLE.wrong },
    { key: "blank", n: row.blank_scorable ?? row.blank, label: "blank", style: SEGMENT_STYLE.blank },
    { key: "bonus", n: row.bonus ?? 0, label: "bonus", style: SEGMENT_STYLE.bonus, glyph: true },
  ];
}

function OutcomeBar({ parts, subject }: { parts: Segment[]; subject: string }) {
  const total = Math.max(1, parts.reduce((s, p) => s + p.n, 0));
  const shown = parts.filter((p) => p.n > 0);
  return (
    <div
      role="img"
      aria-label={`${subject}: ${shown.map((p) => `${p.n} ${p.label}`).join(", ")}`}
      className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-[3px] [print-color-adjust:exact]"
    >
      {shown.map((p) => (
        <span
          key={p.key}
          className={cn("grid h-full place-items-center overflow-hidden", p.glyph ? "min-w-2.5 shrink-0" : "min-w-[3px]")}
          style={{ ...p.style, width: `${(p.n / total) * 100}%` }}
        >
          {p.glyph ? <Star className="size-2 fill-heading text-heading" aria-hidden strokeWidth={1.75} /> : null}
        </span>
      ))}
    </div>
  );
}

/** "18 right · 8 wrong · 19 blank · 1 bonus" with a swatch before each count. */
function Counts({ parts, className }: { parts: Segment[]; className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-fg-muted", className)}>
      {parts
        .filter((p) => p.n > 0 || p.key === "right" || p.key === "wrong" || p.key === "blank")
        .map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1 whitespace-nowrap">
            <Swatch kind={(p.key === "full" ? "right" : p.key === "zero" ? "wrong" : p.key) as keyof typeof SEGMENT_STYLE} />
            <span className={cn(numeric, "font-semibold text-fg")}>{p.n}</span> {p.label}
          </span>
        ))}
    </p>
  );
}

function rowFacts(row: SubjectRollup, mcq: boolean) {
  const right = row.right ?? 0;
  const attempted = row.attempted ?? 0;
  const penalty = row.penalty ?? 0;
  return {
    parts: segments(row, mcq),
    right,
    attempted,
    scorable: row.questions - (row.bonus ?? 0),
    penalty,
    band: row.band ?? "needs_attention",
  };
}

/**
 * Marks by subject: one card per subject in its subject colour, with the band, the score and its
 * share of the subject's marks as a bar, right / wrong / blank / bonus as a stacked bar with counts,
 * and one caption line (answered, right when answered, negative marking). A one-word diagnosis sits
 * under the subject name.
 */
export function SubjectCards({ result }: { result: Result }) {
  const rows = result.subject_rollup;
  const mcq = result.question_evaluations.some((q) => q.question_type === "mcq");
  const negative = mcq && rows.some((r) => (r.penalty ?? 0) > 0);
  if (!rows.length) return <p className="text-sm text-fg-muted">No subject marks were recorded for this result.</p>;
  return (
    <ul
      aria-label="Marks by subject"
      className={cn(
        "grid grid-cols-1 gap-3 min-[640px]:grid-cols-2 print:grid-cols-2",
        rows.length >= 4 ? "min-[1101px]:grid-cols-4" : rows.length === 3 ? "min-[1101px]:grid-cols-3" : "",
      )}
    >
      {rows.map((row) => {
        const f = rowFacts(row, mcq);
        const colour = subjectColor(row.subject);
        const caption = [
          `Answered ${f.attempted}/${f.scorable}`,
          mcq ? `right when answered ${fmtPct1(f.right, f.attempted)} (${f.right} of ${f.attempted})` : null,
        ].filter(Boolean);
        return (
          <li
            key={row.subject}
            id={`subject-${slug(row.subject)}`}
            className={cn(
              "flex min-w-0 flex-col gap-2.5 rounded-panel border border-panel-border border-t-[3px] bg-surface p-3 print:break-inside-avoid [print-color-adjust:exact]",
              scrollMargin,
            )}
            style={{ borderTopColor: colour }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-heading">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: colour }} />
                  {row.subject}
                </h3>
                {row.diagnosis ? <p className="mt-0.5 text-xs text-fg-muted">{DIAGNOSIS[row.diagnosis]}</p> : null}
              </div>
              <BandChip band={f.band} label={URGENCY_LABELS[f.band]} />
            </div>
            <p className={cn("leading-none", numeric)}>
              <span className="text-figure font-extrabold tracking-[-0.04em] text-heading">{fmtMarks(row.score)}</span>
              <span className="text-sm text-fg-muted">/{fmtMarks(row.max_marks)}</span>
            </p>
            <Progress
              value={Math.max(0, row.score)}
              max={row.max_marks}
              tone="green"
              label={<span className="font-normal text-fg-muted"><span className={cn(numeric, "font-semibold text-heading")}>{fmtPct1(row.score, row.max_marks)}</span> of the subject&apos;s marks</span>}
            />
            <div className="border-t border-line-soft pt-2.5">
              <OutcomeBar parts={f.parts} subject={row.subject} />
              <Counts parts={f.parts} className="mt-1.5" />
            </div>
            <p className={cn("text-xs text-fg-muted", numeric)}>
              {caption.join(" · ")}
              {negative ? (
                <>
                  {" · "}negative marking{" "}
                  <span className={f.penalty > 0 ? "font-semibold text-bad-600" : "text-fg"}>{fmtMarks(-f.penalty)}</span>
                </>
              ) : null}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
