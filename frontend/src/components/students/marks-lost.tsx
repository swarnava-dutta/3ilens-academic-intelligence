"use client";

import { ChartNoAxesColumn } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/states";
import { plural } from "@/lib/format";
import type { RosterRow } from "@/lib/types";
import { fmtMarks, pct0, subjectColor } from "./format";
import { WRONG_HATCH } from "@/components/report/summary/tokens";

const SUBJECT_ORDER = ["physics", "chemistry", "botany", "zoology", "biology"];

type SubjectAvg = { subject: string; pct: number; score: number; max: number | null; n: number };

function subjectAverages(rows: RosterRow[]): SubjectAvg[] {
  const by = new Map<string, { subject: string; pcts: number[]; scores: number[]; maxes: Set<number> }>();
  for (const r of rows) {
    if (!r.latest) continue;
    for (const s of r.subjects) {
      const key = s.subject.trim().toLocaleLowerCase();
      const e = by.get(key) ?? { subject: s.subject, pcts: [], scores: [], maxes: new Set<number>() };
      e.pcts.push(s.pct);
      e.scores.push(s.score);
      e.maxes.add(s.max_marks);
      by.set(key, e);
    }
  }
  const rank = (s: string) => {
    const i = SUBJECT_ORDER.indexOf(s.toLocaleLowerCase());
    return i < 0 ? SUBJECT_ORDER.length : i;
  };
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return [...by.values()]
    .map((e) => ({
      subject: e.subject,
      pct: mean(e.pcts),
      score: mean(e.scores),
      max: e.maxes.size === 1 ? [...e.maxes][0] : null,
      n: e.pcts.length,
    }))
    .sort((a, b) => rank(a.subject) - rank(b.subject) || a.subject.localeCompare(b.subject));
}

/** Average score per subject as horizontal bars in the subject colours, with the whole-paper
 * average as a dashed reference line. */
function SubjectBars({ items, overall }: { items: SubjectAvg[]; overall: number | null }) {
  const label =
    `Average score by subject: ${items.map((s) => `${s.subject} ${pct0(s.pct)}`).join(", ")}.` +
    (overall !== null ? ` Whole paper ${pct0(overall)}.` : "");
  return (
    <div role="img" aria-label={label} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
      {overall !== null ? (
        <>
          <span />
          <span className="relative h-4 text-xs text-fg-muted">
            <span
              className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
              style={{ left: `clamp(3.5rem, ${overall}%, calc(100% - 3.5rem))` }}
            >
              Whole paper {pct0(overall)}
            </span>
          </span>
          <span />
        </>
      ) : null}
      {items.map((s) => (
        <div key={s.subject} className="contents">
          <span className="truncate text-dense text-fg">{s.subject}</span>
          <span className="relative h-3 rounded-tag bg-line-soft [print-color-adjust:exact]">
            <span
              className="absolute inset-y-0 left-0 rounded-r-tag"
              style={{ width: `${Math.min(100, Math.max(0, s.pct))}%`, background: subjectColor(s.subject) }}
            />
            {overall !== null ? (
              <span
                className="absolute -inset-y-1 w-0 border-l border-dashed border-fg-muted"
                style={{ left: `${Math.min(100, Math.max(0, overall))}%` }}
              />
            ) : null}
          </span>
          <span className="text-right text-dense tabular-nums text-fg">
            <span className="font-medium text-heading">{pct0(s.pct)}</span>
            {s.max !== null ? (
              <span className="ml-1.5 text-xs text-fg-muted">
                {fmtMarks(Math.round(s.score))}/{fmtMarks(s.max)}
              </span>
            ) : null}
          </span>
        </div>
      ))}
    </div>
  );
}

const OUTCOMES = [
  { key: "correct", label: "Right", swatch: "bg-answer-right", fill: "var(--color-answer-right)" },
  // Hatched, as everywhere else: colour is never the only cue for a wrong answer.
  { key: "wrong", label: "Wrong", swatch: "bg-answer-wrong", fill: WRONG_HATCH },
  { key: "blank", label: "Left blank", swatch: "bg-answer-blank", fill: "var(--color-answer-blank)" },
] as const;

/** Correct / wrong / blank on the negatively marked papers, as one 100% bar plus a legend with the
 * average per paper. */
function AnswerBar({ rows }: { rows: RosterRow[] }) {
  const papers = rows.flatMap((r) => (r.latest && r.negative_marking ? [r.negative_marking] : []));
  if (papers.length === 0) {
    return <p className="text-dense text-fg-muted">No negatively marked MCQ paper in this batch and test.</p>;
  }
  const sum = { correct: 0, wrong: 0, blank: 0 };
  let lost = 0;
  let attempted = 0;
  for (const p of papers) {
    sum.correct += p.correct;
    sum.wrong += p.wrong;
    sum.blank += p.blank;
    lost += p.marks_lost;
    attempted += p.attempted;
  }
  const total = sum.correct + sum.wrong + sum.blank || 1;
  const items = new Set(papers.map((p) => p.items));
  const schemes = new Set(papers.map((p) => p.scheme));
  const per = (n: number) => Math.round(n / papers.length);
  const accuracy = attempted > 0 ? (sum.correct / attempted) * 100 : null;
  const label =
    `Answers on ${plural(papers.length, "paper")}: ${OUTCOMES.map((o) => `${o.label.toLowerCase()} ${pct0((sum[o.key] / total) * 100)}`).join(", ")}.`;
  return (
    <div className="space-y-3">
      <div role="img" aria-label={label} className="flex h-4 gap-0.5 [print-color-adjust:exact]">
        {OUTCOMES.map((o) =>
          sum[o.key] > 0 ? (
            <span
              key={o.key}
              className="first:rounded-l-tag last:rounded-r-tag"
              style={{ width: `${(sum[o.key] / total) * 100}%`, background: o.fill }}
            />
          ) : null,
        )}
      </div>
      <dl className="grid grid-cols-3 gap-3">
        {OUTCOMES.map((o) => (
          <div key={o.key} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-xs text-fg-muted">
              <span
                aria-hidden
                className={`size-2.5 shrink-0 rounded-[2px] [print-color-adjust:exact] ${o.swatch}`}
                style={o.key === "wrong" ? { background: o.fill } : undefined}
              />
              {o.label}
            </dt>
            <dd className="mt-0.5 whitespace-nowrap tabular-nums">
              <span className="text-base font-semibold text-heading">{per(sum[o.key])}</span>
              <span className="ml-1 text-xs text-fg-muted">{pct0((sum[o.key] / total) * 100)}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-dense text-fg-muted">
        Average per paper
        {items.size === 1 ? ` of ${[...items][0]} questions` : ""}
        {schemes.size === 1 ? `, ${[...schemes][0].replace(/-/g, "−").replace(/\s+/g, "")} marking` : ""}.
        {accuracy !== null ? ` Right when answered: ${pct0(accuracy)}.` : ""} Wrong answers cost{" "}
        {fmtMarks(Math.round((lost / papers.length) * 10) / 10)} marks a paper.
      </p>
    </div>
  );
}

/** "Where marks are lost": average score by subject, then correct / wrong / blank on the
 * negatively marked papers. Latest paper per student. */
export function MarksLost({ rows }: { rows: RosterRow[] }) {
  const graded = rows.filter((r) => r.latest);
  const subjects = subjectAverages(graded);
  const overall = graded.length ? graded.reduce((s, r) => s + (r.latest?.pct ?? 0), 0) / graded.length : null;
  return (
    <Panel
      icon={ChartNoAxesColumn}
      title="Where Marks Are Lost"
      description={`Latest paper each · averaged over ${plural(graded.length, "graded student")}`}
    >
      {graded.length === 0 ? (
        <EmptyState title="Nothing graded yet." body="Subject scores and answer counts appear once a sheet is marked." />
      ) : (
        <div className="space-y-4">
          <section aria-labelledby="marks-subject">
            <h4 id="marks-subject" className="mb-2 text-sm font-bold text-heading">
              By Subject
            </h4>
            {subjects.length > 0 ? (
              <SubjectBars items={subjects} overall={subjects.length > 1 ? overall : null} />
            ) : (
              <p className="text-dense text-fg-muted">These papers have no subject breakdown.</p>
            )}
          </section>
          <section aria-labelledby="marks-answers" className="border-t border-line-soft pt-4">
            <h4 id="marks-answers" className="mb-2 text-sm font-bold text-heading">
              By Answer
            </h4>
            <AnswerBar rows={graded} />
          </section>
        </div>
      )}
    </Panel>
  );
}
