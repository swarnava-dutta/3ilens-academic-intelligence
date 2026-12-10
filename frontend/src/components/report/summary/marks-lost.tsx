"use client";

import { Donut, Tag, th, type Tone } from "@/components/ui";
import type { KeyInsight, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtMarks } from "../format";
import { KeyInsights } from "./key-insights";
import { penaltyOf } from "./score-hero";
import { Swatch } from "./subject-cards";
import { numeric } from "./tokens";

/**
 * Where the paper's marks went: scored, lost on blanks and lost on wrong (or partly right) answers.
 * Scored + lost is the paper's total, because the score already has the penalties taken off.
 * `deducted` is the part of the wrong answers' loss taken off by negative marking, from the same
 * per-question penalties as the summary band's "Negative marking" figure. Penalties that take the
 * score below zero are outside the paper: they are `belowZero`, not part of the marks lost.
 */
function marksSplit(result: Result) {
  let blank = 0;
  let blankN = 0;
  let wrong = 0;
  let wrongN = 0;
  for (const q of result.question_evaluations) {
    if (q.result_kind === "bonus") continue;
    const lost = Math.max(0, q.max_marks - q.estimated_marks);
    if (q.result_kind === "blank") {
      blank += lost;
      blankN += 1;
    } else if (lost > 0) {
      wrong += lost;
      wrongN += 1;
    }
  }
  const deducted = Math.min(wrong, penaltyOf(result));
  const belowZero = Math.min(deducted, Math.max(0, -result.total_score));
  return { scored: Math.max(0, result.total_score), blank, blankN, wrong: wrong - belowZero, wrongN, deducted: deducted - belowZero, belowZero };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Share of the marks lost: half or more is the main cause, a fifth or more a real one. */
function impact(marks: number, lost: number): { label: string; tone: Tone } {
  if (marks <= 0 || lost <= 0) return { label: "None", tone: "ok" };
  const share = marks / lost;
  if (share >= 0.5) return { label: "High", tone: "bad" };
  if (share >= 0.2) return { label: "Moderate", tone: "warn" };
  return { label: "Low", tone: "neutral" };
}

/**
 * "Why marks were lost": a donut of the paper's marks (scored, lost on wrong answers, lost on blanks,
 * in the answer-outcome colours) with the marks lost in the centre; a small table of the two causes
 * with their questions, marks and an impact pill, plus the scored segment; the split of the wrong answers' loss into marks not
 * earned and negative marking; then one line on which cost more. Older callers can pass `insights`
 * to show them under it; the report page shows them in its own takeaways panel.
 */
export function MarksLost({ result, insights = [] }: { result: Result; insights?: KeyInsight[] }) {
  const s = marksSplit(result);
  const mcq = result.question_evaluations.some((q) => q.question_type === "mcq");
  const lost = s.blank + s.wrong;
  if (s.scored + lost <= 0) return <p className="text-dense text-fg-muted">No question-level marks were recorded for this result.</p>;
  if (lost <= 0) return <p className="text-sm text-fg">No marks were lost on this paper.</p>;
  const wrongLabel = mcq ? plural(s.wrongN, "wrong answer", "wrong answers") : `${s.wrongN} wrong or partly right`;
  const fallback =
    s.blank >= s.wrong ? "Blanks cost more marks than wrong answers." : "Wrong answers cost more marks than blanks.";
  const rows = [
    { key: "wrong", kind: "wrong" as const, label: mcq ? "Wrong answers" : "Wrong or partly right", n: s.wrongN, marks: s.wrong },
    { key: "blank", kind: "blank" as const, label: "Left blank", n: s.blankN, marks: s.blank },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Donut
          size={128}
          segments={[
            { label: "Marks scored", value: s.scored, color: "right" },
            { label: `Marks lost on ${wrongLabel}`, value: s.wrong, color: "wrong" },
            { label: `Marks lost on ${plural(s.blankN, "blank", "blanks")}`, value: s.blank, color: "blank" },
          ]}
          centre={{ value: fmtMarks(lost), label: "marks lost" }}
          label={
            `${fmtMarks(lost)} of ${fmtMarks(s.scored + lost)} marks were lost: ${fmtMarks(s.blank)} on ` +
            `${plural(s.blankN, "blank", "blanks")} and ${fmtMarks(s.wrong)} on ${wrongLabel}` +
            `${s.deducted > 0 ? ` (${fmtMarks(s.deducted)} of them taken off by negative marking)` : ""}.` +
            `${s.belowZero > 0 ? ` Negative marking took ${fmtMarks(s.belowZero)} more, below zero.` : ""}`
          }
          className="mx-auto shrink-0 sm:mx-0"
        />
        <div className="min-w-0 flex-1 basis-56 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Marks scored and lost by cause</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(th, "rounded-l-control px-2 py-1.5")}>Cause</th>
                <th scope="col" className={cn(th, "px-2 py-1.5 text-right")}>Questions</th>
                <th scope="col" className={cn(th, "px-2 py-1.5 text-right")}>Marks</th>
                <th scope="col" className={cn(th, "rounded-r-control px-2 py-1.5")}>Impact</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line-soft">
                <th scope="row" className="px-2 py-2 text-left text-dense font-semibold text-heading">
                  <span className="inline-flex items-center gap-1.5">
                    <Swatch kind="right" />
                    Marks scored
                  </span>
                </th>
                <td className="px-2 py-2 text-right text-dense text-fg-muted"><span aria-label="Not applicable">—</span></td>
                <td className={cn("whitespace-nowrap px-2 py-2 text-right text-dense font-semibold text-heading", numeric)}>{fmtMarks(s.scored)}</td>
                <td className="px-2 py-2 text-dense text-fg-muted"><span aria-label="Not applicable">—</span></td>
              </tr>
              {rows.map((r) => {
                const level = impact(r.marks, lost);
                return (
                  <tr key={r.key} className="border-b border-line-soft last:border-b-0">
                    <th scope="row" className="px-2 py-2 text-left text-dense font-semibold text-heading">
                      <span className="inline-flex items-center gap-1.5">
                        <Swatch kind={r.kind} />
                        {r.label}
                      </span>
                    </th>
                    <td className={cn("whitespace-nowrap px-2 py-2 text-right text-dense text-fg", numeric)}>{r.n}</td>
                    <td className={cn("whitespace-nowrap px-2 py-2 text-right text-dense font-semibold text-heading", numeric)}>
                      {r.marks > 0 ? fmtMarks(-r.marks) : "0"}
                    </td>
                    <td className="px-2 py-2">
                      <Tag tone={level.tone}>{level.label}</Tag>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {s.deducted > 0 ? (
        <p className="text-xs text-fg-muted">
          Of the {fmtMarks(s.wrong)} marks lost on wrong answers, {fmtMarks(s.wrong - s.deducted)} could have been earned
          and {fmtMarks(s.deducted)} were taken off by negative marking.
        </p>
      ) : null}
      {s.belowZero > 0 ? (
        <p className="text-xs text-fg-muted">
          Negative marking took {fmtMarks(s.belowZero)} more {s.belowZero === 1 ? "mark" : "marks"}, so the score is{" "}
          <span className={numeric}>{fmtMarks(result.total_score)}</span>.
        </p>
      ) : null}
      <p className="border-t border-line-soft pt-2.5 text-sm font-semibold text-heading">{fallback}</p>
      {insights.length ? <KeyInsights insights={insights} counts={result.outcome_counts} /> : null}
    </div>
  );
}
