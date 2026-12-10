"use client";

import { useState } from "react";
import type { Confusion, Intervention, Priority, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SOURCE_LABEL, fmtNumber, fraction, uniqueSorted } from "./format";
import { QRefChip, observedPriorities, topicRow } from "./immediate-reading";
import { FoldSection } from "./fold";
import { openSourcePage } from "./report-events";

/** Stored intervention, or a rule-template one built from the topic (older rows have none). */
function interventionFor(p: Priority): Intervention {
  if (p.intervention && (p.intervention.teach || p.intervention.practice || p.intervention.check_criterion)) {
    return p.intervention;
  }
  return {
    teach: `Re-teach ${p.topic}: walk through the missed rubric points from the trigger questions.`,
    practice: `5 unseen ${p.topic} questions of the same type, worked with full steps.`,
    check_criterion: `≥4/5 correct on fresh ${p.topic} items; teacher checks the working.`,
    source: "template",
  };
}

/** Trigger questions: stored on the priority, else the topic's questions. */
function triggerQuestions(result: Result, p: Priority): number[] {
  if (p.trigger_questions.length) return uniqueSorted(p.trigger_questions);
  return uniqueSorted(topicRow(result, p.topic)?.questions ?? []);
}

/** First source page of the trigger questions (null when the scan has no page references). */
function firstSourcePage(result: Result, questions: number[]): number | null {
  const pages = result.question_evaluations
    .filter((q) => questions.includes(q.question))
    .flatMap((q) => q.source_pages)
    .filter((n) => n > 0);
  return pages.length ? Math.min(...pages) : null;
}

function OpenSourcePage({ result, questions }: { result: Result; questions: number[] }) {
  const page = firstSourcePage(result, questions);
  if (result.submission.is_demo) {
    return <span className="text-xs text-fg-muted">Synthetic record - no source scan</span>;
  }
  if (page === null) {
    return <span className="text-xs text-fg-muted">No page reference recorded</span>;
  }
  return (
    <button
      type="button"
      onClick={() => openSourcePage(page)}
      className="rounded-tag text-sm font-medium text-accent-700 underline-offset-2 transition-colors duration-150 hover:text-accent-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      Open source page {page}
    </button>
  );
}

/** Segmented P1..Pn chooser with the Teach / Practice / Check intervention for the chosen topic. */
export function InterventionChooser({
  result,
  showTriggers = true,
}: {
  result: Result;
  /** False where the action-plan table below already lists each priority's questions. */
  showTriggers?: boolean;
}) {
  const priorities = observedPriorities(result);
  const [index, setIndex] = useState(0);
  const current = priorities[Math.min(index, priorities.length - 1)];

  if (!current) {
    return (
      <FoldSection id="intervention-chooser" title="Choose an intervention">
        <p className="text-sm text-fg-muted">
          No topic needs an intervention on this assessment: every assessed topic is at or near full marks.
        </p>
      </FoldSection>
    );
  }

  const iv = interventionFor(current);
  const qs = triggerQuestions(result, current);
  const row = topicRow(result, current.topic);
  // The report's counts: right / wrong / blank / bonus (a bonus is never folded into "full").
  const own = result.question_evaluations.filter((q) => q.topic === current.topic);
  const kind = (k: string) => own.filter((q) => q.result_kind === k).length;
  const mcq = own.length > 0 && own.every((q) => q.question_type === "mcq");
  const counts = row
    ? mcq
      ? [`${kind("right")} right`, `${kind("wrong")} wrong`, `${kind("blank")} blank`, kind("bonus") ? `${kind("bonus")} bonus` : null]
      : [`${row.full} full`, `${row.partial} partial`, `${row.zero} zero`, `${row.blank} blank`]
    : [];
  const steps = [
    { key: "Teach", text: iv.teach },
    { key: "Practice", text: iv.practice },
    { key: "Check", text: iv.check_criterion },
  ];

  return (
    <FoldSection
      id="intervention-chooser"
      title="Choose an intervention"
      description="Priorities in the order of marks lost on this paper. Check each one before acting on it."
      className="print:hidden"
    >
      <div role="tablist" aria-label="Priority topics" className="flex flex-wrap border-b border-line">
        {priorities.map((p, i) => {
          const active = p === current;
          return (
            <button
              key={p.topic}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="intervention-panel"
              onClick={() => setIndex(i)}
              title={p.topic}
              className={cn(
                "-mb-px min-h-10 border-b-2 px-3 py-2 text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                active ? "border-accent-600 text-heading" : "border-transparent text-fg-muted hover:text-heading",
              )}
            >
              <span className={cn("text-xs font-semibold tabular-nums", active ? "text-accent-700" : "text-fg-muted")}>P{i + 1}</span>
              <span className="ml-1.5 hidden max-w-[10rem] truncate align-bottom sm:inline-block">{p.topic}</span>
            </button>
          );
        })}
      </div>

      <div id="intervention-panel" role="tabpanel" className="pt-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-fg-muted">
              P{Math.min(index, priorities.length - 1) + 1}, {current.subject}
            </p>
            <p className="text-base font-semibold text-heading">{current.topic}</p>
            <p className="text-sm text-fg-muted">
              Observed{" "}
              <span className="font-semibold tabular-nums">
                {row ? fraction(row.score, row.max_marks) : `${fmtNumber(current.mastery, 0)}%`}
              </span>
              {counts.length ? `, ${counts.filter(Boolean).join(", ")}` : ""}
            </p>
          </div>
          <span className="text-xs text-fg-muted">{SOURCE_LABEL[iv.source]}</span>
        </div>

        <dl className="mt-3 divide-y divide-line-soft border-y border-line">
          {steps.map(({ key, text }) => (
            <div key={key} className="grid gap-1 py-2.5 sm:grid-cols-[6rem_1fr] sm:gap-3">
              <dt className="text-xs font-medium leading-5 text-fg-muted">{key}</dt>
              <dd className="text-sm leading-normal text-fg">{text || "—"}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {showTriggers ? (
            <>
              <span className="text-xs font-medium text-fg-muted">Trigger questions</span>
              {qs.length ? qs.map((q) => <QRefChip key={q} q={q} />) : <span className="text-xs text-fg-muted">—</span>}
            </>
          ) : (
            <span className="text-xs text-fg-muted">
              {qs.length} trigger {qs.length === 1 ? "question" : "questions"}, listed in the table below.
            </span>
          )}
          <span className="ml-auto">
            <OpenSourcePage result={result} questions={qs} />
          </span>
        </div>
        <p className="mt-3 text-xs text-fg-muted">Root cause not proven: the evaluator&apos;s reading, pending teacher review.</p>
      </div>
    </FoldSection>
  );
}

/** Printable action-plan table (SAIR page 5 "Evidence-linked teacher interventions"). */
export function ActionPlanTable({ result }: { result: Result }) {
  const priorities = observedPriorities(result);
  return (
    <FoldSection
      id="action-plan-table"
      title="Teacher actions by priority"
      description="Teacher action and a measurable retest per priority. Check with your teacher before starting."
    >
      {priorities.length === 0 ? (
        <p className="text-sm text-fg-muted">
          No priority topics on this assessment.
        </p>
      ) : (
        <div className="relative overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[40rem] border-collapse text-sm print:min-w-0">
            <caption className="sr-only">Teacher action plan</caption>
            <thead>
              <tr className="border-b border-line-strong text-left text-xs text-fg-muted">
                <th scope="col" className="w-[24%] px-3 py-2 font-medium">Priority / topic</th>
                <th scope="col" className="w-[16%] px-3 py-2 font-medium">Trigger questions</th>
                <th scope="col" className="px-3 py-2 font-medium">Teacher action and suggested measurable retest</th>
              </tr>
            </thead>
            <tbody>
              {priorities.map((p, i) => {
                const iv = interventionFor(p);
                const qs = triggerQuestions(result, p);
                return (
                  <tr key={p.topic} className="border-b border-line align-top print:break-inside-avoid">
                    <th scope="row" className="px-3 py-2.5 text-left font-medium text-fg">
                      P{i + 1} | {p.topic}
                      <span className="block text-xs font-normal text-fg-muted">{p.subject}</span>
                    </th>
                    <td className="px-3 py-2.5">
                      <span className="flex flex-wrap gap-1">
                        {qs.length ? qs.map((q) => <QRefChip key={q} q={q} />) : "—"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-fg">
                      <p>
                        <span className="font-medium text-heading">Teach:</span> {iv.teach}
                      </p>
                      <p className="mt-0.5">
                        <span className="font-medium text-heading">Practice:</span> {iv.practice}
                      </p>
                      <p className="mt-0.5">
                        <span className="font-medium text-heading">Criterion:</span> {iv.check_criterion}
                      </p>
                      <p className="mt-0.5 text-xs text-fg-muted">{SOURCE_LABEL[iv.source]}</p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </FoldSection>
  );
}

const CONTRAST_ROWS = ["Definition in one line", "Signature example", "How to tell them apart"];

function ConfusionItem({ c }: { c: Confusion }) {
  return (
    <li className="py-4 first:pt-0 print:break-inside-avoid">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-base font-semibold text-heading">
          {c.concept_a} <span className="px-1 text-accent-700" aria-label="versus">↔</span> {c.concept_b}
        </p>
        {c.question !== null ? <QRefChip q={c.question} /> : null}
      </div>
      {c.evidence ? <p className="mt-1.5 text-sm leading-normal text-fg">{c.evidence}</p> : null}

      <div className="mt-3">
        <h4 className="text-xs font-medium text-fg-muted">Disambiguation drill (suggested)</h4>
        <div className="relative mt-2 overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[24rem] border-collapse text-xs print:min-w-0">
            <thead>
              <tr>
                <th scope="col" className="border border-line bg-surface px-2 py-1 text-left font-medium text-fg-muted">
                  Contrast table
                </th>
                <th scope="col" className="border border-line bg-surface px-2 py-1 text-left font-semibold text-heading">
                  {c.concept_a}
                </th>
                <th scope="col" className="border border-line bg-surface px-2 py-1 text-left font-semibold text-heading">
                  {c.concept_b}
                </th>
              </tr>
            </thead>
            <tbody>
              {CONTRAST_ROWS.map((r) => (
                <tr key={r}>
                  <th scope="row" className="border border-line bg-surface px-2 py-1.5 text-left font-normal text-fg-muted">
                    {r}
                  </th>
                  <td className="border border-line bg-surface px-2 py-1.5 text-fg-muted">student completes</td>
                  <td className="border border-line bg-surface px-2 py-1.5 text-fg-muted">student completes</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-xs text-fg">
          <li>Define {c.concept_a} and {c.concept_b} in one line each.</li>
          <li>Give one example that is {c.concept_a} but not {c.concept_b}.</li>
          <li>Give one example that is {c.concept_b} but not {c.concept_a}.</li>
          <li>
            Re-answer {c.question !== null ? `Q${c.question}` : "the original question"} and name which concept applies, and why.
          </li>
        </ol>
      </div>
    </li>
  );
}

/** Concept confusions (FR-4.9): A ↔ B pairs the evaluator saw, each with a contrast drill. */
export function ConfusionsCard({ result }: { result: Result }) {
  const items = result.confusions;
  return (
    <FoldSection
      id="confusions"
      title="Concept confusions"
      description="Pairs of concepts the evaluator saw mixed up in the answers (the evaluator's reading, not proven)."
      action={items.length ? <span className="text-sm tabular-nums text-fg-muted">{items.length}</span> : null}
    >
      {items.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {result.submission.is_demo
            ? "Synthetic record - no AI call, so no concept confusions were analysed."
            : "No concept confusions were flagged on this answer sheet."}
        </p>
      ) : (
        <ul className="divide-y divide-line-soft">
          {items.map((c, i) => (
            <ConfusionItem key={`${c.concept_a}-${c.concept_b}-${i}`} c={c} />
          ))}
        </ul>
      )}
    </FoldSection>
  );
}
