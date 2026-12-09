"use client";

import { CircleCheck, CircleMinus, CircleX, ListChecks, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button, Panel, Segmented, Tag, focusRing, type Tone } from "@/components/ui";
import { plural } from "@/lib/format";
import type { Answers } from "@/lib/tests-api";
import type { MockQuestion, MockSolution } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AiLabel } from "./ai-label";
import { grade, letter, optionSlots, pyqLabel, type Grade } from "./format";
import { MathText } from "./math-text";
import { Figures, QuestionStem } from "./question-view";
import { SubjectDot } from "./section-pills";

/** The marks pill of a graded answer (students see their marks per question). */
const MARK_TAG: Record<Grade, { text: string; tone: Tone }> = {
  correct: { text: "+4 marks", tone: "ok" },
  wrong: { text: "−1 marks", tone: "bad" },
  blank: { text: "0 marks", tone: "neutral" },
  bonus: { text: "+4 marks", tone: "ok" },
};

const GRADE_TAG: Record<Grade, { label: string; tone: Tone; icon: LucideIcon }> = {
  correct: { label: "Correct", tone: "ok", icon: CircleCheck },
  wrong: { label: "Wrong", tone: "bad", icon: CircleX },
  blank: { label: "Not answered", tone: "neutral", icon: CircleMinus },
  bonus: { label: "Dropped, +4 to all", tone: "neutral", icon: CircleMinus },
};

const PAGE = 20;

type Show = "wrong" | "blank" | "all";

/**
 * Every question after submission, grouped by chapter: the question as text with the printed copy
 * under "View original", the options with the student's answer and the accepted ones, and the
 * worked solution folded under "Solution". Opens on the wrong answers; 20 at a time.
 */
export function AnswerReview({
  questions,
  answers,
  answerKey,
  solutions,
  dropped = 0,
  showSolutions = true,
}: {
  questions: MockQuestion[];
  /** The locked response set that was scored. */
  answers: Answers;
  answerKey: Record<string, string[]>;
  solutions: Record<string, MockSolution>;
  /** Questions dropped from the paper (an empty key). */
  dropped?: number;
  showSolutions?: boolean;
}) {
  const rows = questions.map((q, i) => {
    const chosen = answers[q.qid] ?? [];
    const key = answerKey[q.qid] ?? [];
    return { q, i, chosen, key, g: grade(chosen, key) };
  });
  const wrong = rows.filter((r) => r.g === "wrong").length;
  const blank = rows.filter((r) => r.g === "blank").length;
  const [show, setShow] = useState<Show>(wrong ? "wrong" : blank ? "blank" : "all");
  const [limit, setLimit] = useState(PAGE);
  const keyed = Object.keys(answerKey).length > 0;

  // Grouped by chapter, in the order each chapter first appears in the paper.
  const shown = rows.filter((r) => show === "all" || r.g === show);
  const groups = new Map<string, typeof shown>();
  for (const r of shown) {
    const chapter = r.q.chapter || r.q.section;
    groups.set(chapter, [...(groups.get(chapter) ?? []), r]);
  }
  const ordered = [...groups.entries()].flatMap(([chapter, list]) =>
    list.map((r, n) => ({ ...r, chapter, first: n === 0 })),
  );
  const page = ordered.slice(0, limit);

  return (
    <Panel
      title={showSolutions ? "Answers and Solutions" : "Your Answers and Marks"}
      icon={ListChecks}
      className="[&_h3]:max-w-[38ch] [&_h3]:text-balance"
      description={showSolutions
        ? "Chapters, difficulty, question text and solutions were produced automatically from past papers and have not been checked by a teacher · answer keys come from the printed papers."
        : "Compare your answers with the paper's answer key · +4 for a correct answer, −1 for a wrong answer, 0 when left blank."}
      action={
        <Segmented<Show>
          label="Show"
          value={show}
          onChange={(v) => {
            setShow(v);
            setLimit(PAGE);
          }}
          options={[
            { value: "wrong", label: `Wrong (${wrong})` },
            { value: "blank", label: `Not answered (${blank})` },
            { value: "all", label: `All (${rows.length})` },
          ]}
        />
      }
    >
      {!keyed ? (
        <p className="text-sm text-fg-muted">The answer key is not available here, so answers cannot be checked.</p>
      ) : page.length ? (
        <>
          {dropped ? (
            <p className="mb-4 rounded-control border-l-[3px] border-l-notice-info bg-accent-50 px-3 py-2 text-dense text-fg">
              {plural(dropped, "question was", "questions were")} dropped from the official paper; everyone gets +4 for
              {dropped === 1 ? " it" : " them"}.
            </p>
          ) : null}
          <ol className="space-y-0">
            {page.map(({ q, i, chosen, key, g, chapter, first }) => {
              const t = GRADE_TAG[g];
              const solution = showSolutions ? solutions[q.qid] : undefined;
              const slots: string[] = q.figure_slots;
              return (
                <li key={q.qid} className="border-t border-line-soft py-4 first:border-t-0 first:pt-0">
                  {first ? (
                    <h3 className="mb-3 flex min-w-0 items-center gap-2 rounded-control bg-sunken px-2.5 py-1.5 text-sm font-bold text-heading">
                      <SubjectDot section={q.section} />
                      <span className="min-w-0 max-w-[38ch] break-words text-balance">{chapter}</span>
                    </h3>
                  ) : null}
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-heading">Question {i + 1}</h4>
                    <Tag tone={t.tone} icon={t.icon}>
                      {t.label}
                    </Tag>
                    {!showSolutions ? <Tag tone={MARK_TAG[g].tone} className="tabular-nums">{MARK_TAG[g].text}</Tag> : null}
                    <span className="min-w-0 max-w-full break-words text-xs text-fg-muted">
                      {q.section} · {pyqLabel(q)}
                    </span>
                  </div>
                  <QuestionStem q={q} number={i + 1} className="mt-3" />
                  <ul className="mt-3 grid max-w-3xl gap-1.5" aria-label={`Options of question ${i + 1}`}>
                    {optionSlots(q).map((text, j) => {
                      const l = letter(j);
                      const accepted = key.includes(l);
                      const picked = chosen.includes(l);
                      return (
                        <li
                          key={l}
                          className={cn(
                            "flex flex-wrap items-start gap-x-2.5 gap-y-1 rounded-control border px-3 py-2 text-sm",
                            accepted
                              ? "border-ok-500 bg-ok-50"
                              : picked
                                ? "border-bad-600 bg-bad-50"
                                : "border-line-soft bg-surface",
                          )}
                        >
                          <span
                            className={cn(
                              "grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold",
                              accepted ? "bg-ok-600 text-white" : picked ? "bg-bad-600 text-white" : "bg-sunken text-heading",
                            )}
                          >
                            {l}
                            <span className="sr-only">.</span>
                          </span>
                          <span className="min-w-0 flex-1 break-words">
                            {text.trim() ? (
                              <MathText text={text} />
                            ) : slots.includes(l) ? null : (
                              <span className="text-fg-muted">As printed</span>
                            )}
                            <Figures q={q} slot={l} number={i + 1} className="mt-1" />
                          </span>
                          {picked || accepted ? (
                            <Tag tone={accepted ? "ok" : "bad"} className="bg-surface">
                              {[
                                picked ? "Your answer" : null,
                                accepted ? (key.length > 1 ? "Accepted" : "Correct") : null,
                              ]
                                .filter(Boolean)
                                .join(", ")}
                            </Tag>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-2 text-dense text-fg-muted">
                    {g === "bonus"
                      ? "Dropped from the official paper: +4 to everyone."
                      : `Your answer: ${chosen.join(", ") || "none"}. ${key.length > 1 ? `Accepted answers: ${key.join(" or ")}. More than one option is accepted for this question.` : `Correct answer: ${key[0]}.`}`}
                  </p>
                  {solution?.text ? (
                    <details className="mt-2 text-sm">
                      <summary className={cn("min-h-11 w-fit max-w-full cursor-pointer rounded-tag py-2 text-dense font-medium text-primary hover:text-primary-hover sm:min-h-0 sm:py-1", focusRing)}>
                        Solution {solution.ai_generated ? <AiLabel>Generated solution</AiLabel> : null}
                      </summary>
                      <div className="mt-2 max-w-3xl space-y-1 break-words text-fg">
                        <p>
                          <MathText text={solution.text} />
                        </p>
                        {solution.note ? (
                          <p className="text-dense text-warning">
                            <MathText text={solution.note} />
                          </p>
                        ) : null}
                      </div>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {ordered.length > page.length ? (
            <div className="mt-4 border-t border-line-soft pt-4">
              <Button onClick={() => setLimit((n) => n + PAGE)}>
                Show {Math.min(PAGE, ordered.length - page.length)} more of {ordered.length - page.length}
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-fg-muted">
          {show === "wrong" ? "No wrong answers." : show === "blank" ? "Every question was answered." : "No questions."}
        </p>
      )}
    </Panel>
  );
}
