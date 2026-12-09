"use client";

import { DetailDisclosure, DetailPanel } from "./analytics/shared";
import { ChevronLeft, ChevronRight, CircleCheck, CircleDashed, CircleHelp, CircleMinus, Lock, Star, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { BloomBadge } from "@/components/shared/bloom-badge";
import { MathText } from "@/components/tests/math-text";
import { getOcrReview } from "@/lib/api";
import { formatConfidence } from "@/lib/format";
import { onlineTestId } from "@/lib/student-api";
import type { QuestionEvaluation, Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  NET_TOTAL_TITLE,
  RESULT_LOOK,
  TONE,
  confidenceTone,
  fmtMarks,
  fmtNumber,
  isBonusNote,
  orJoin,
  ratioPct,
  resultLabel,
  toneFor,
} from "./format";
import { MeterBar } from "./primitives";
import { DetailTag as Pill } from "./analytics/shared";
import { DetailPanel as FoldSection } from "./analytics/shared";
import { scrollMargin } from "./section-nav";
import { SHOW_QUESTION_EVENT, openSourcePage, takePendingQuestion } from "./report-events";
import { focusRing } from "./summary/tokens";
import { UncertainText } from "./uncertain-text";
import { AnswerCheck } from "./answer-check";
import { useReportView } from "./report-view-mode";

export function answerLabel(q: QuestionEvaluation): string | null {
  const selected = (q.selected_option ?? "").trim().toUpperCase();
  const raw = q.student_answer.trim().toUpperCase();
  const multiple = selected === "MULTI" || (q.question_type === "mcq" && /^[A-F1-6](?:\s*(?:,|;|\/|&|OR|\s)\s*[A-F1-6])+$/.test(raw));
  if (multiple) return `Multiple marked${raw && raw !== "MULTI" ? `: ${q.student_answer}` : ""}`;
  if (selected === "UNKNOWN") return "Hard to read";
  if (!selected && !raw) return "Blank";
  return null;
}

/** "p. 2" chip that opens the page in the source-page viewer (the "Original pages" section). */
function SourcePageChip({ page, className }: { page: number; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => openSourcePage(page)}
      title={`Open page ${page} of the original scan`}
      className={cn(
        "inline-flex min-h-11 sm:min-h-0 items-center rounded-tag border border-line-strong bg-surface px-1.5 py-0.5 text-xs text-accent-700 transition-colors duration-150 hover:bg-accent-50 hover:text-accent-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        className,
      )}
    >
      p. {page}
    </button>
  );
}

/** How the question went, in the paper's vocabulary: "Wrong −1", "Right +4", "Bonus +4", "Blank 0", "Partial credit". */
export function OutcomeBadge({ q, className }: { q: QuestionEvaluation; className?: string }) {
  const kind = q.result_kind ?? "partial";
  const look = RESULT_LOOK[kind];
  return (
    <Pill className={cn("text-xs", look.pill, className)}>
      {kind === "bonus" ? <Star className="size-3" aria-hidden strokeWidth={1.75} /> : null}
      {answerLabel(q) ?? resultLabel(q)}
    </Pill>
  );
}

/**
 * How the key settles an MCQ, read from its marking note: "Bonus question - full marks to everyone",
 * "Accepted options B or C" (a key that accepts several options) or, for another option marked on
 * such a key, "Marked D, accepted B or C".
 */
function mcqKeyNote(note: string | null): { bonus: boolean; accepted: string[] } {
  const text = note ?? "";
  const match = /[Aa]ccepted(?: options?:?)?\s+([A-F](?:\s*(?:,|or|\/)\s*[A-F])+)/.exec(text);
  return {
    bonus: isBonusNote(text),
    accepted: match ? [...new Set(match[1].match(/[A-F]/g) ?? [])] : [],
  };
}

/** "B" / "B or C" from the key (accepted_options, else the grader's note). */
function acceptedText(q: QuestionEvaluation): string {
  const opts = q.accepted_options?.length ? q.accepted_options : mcqKeyNote(q.marking_note).accepted;
  return opts.length ? orJoin(opts) : (q.correct_option ?? "?");
}

const signedMarks = (n: number) => (n > 0 ? `+${fmtMarks(n)}` : fmtMarks(n));

/** MCQ outcome line: "Marked B, Accepted B, +4", "Marked A, Accepted B or C, −1", "Not answered, Accepted B, 0"... */
function mcqOutcome(q: QuestionEvaluation): { text: string; Icon: LucideIcon; look: string } {
  const sel = (q.selected_option ?? "").trim().toUpperCase();
  const marks = signedMarks(q.estimated_marks);
  const marked = answerLabel(q) ?? `Marked ${sel}`;
  if (q.result_kind === "bonus" || q.bonus || mcqKeyNote(q.marking_note).bonus) {
    return { text: `${marked}, Bonus question, ${marks}`, Icon: CircleCheck, look: "text-accent-800" };
  }
  const key = `Accepted ${acceptedText(q)}`;
  if (!sel) return { text: `${marked}, ${key}, ${marks}`, Icon: CircleDashed, look: "text-fg" };
  if (sel === "UNKNOWN") return { text: `${marked}, ${key}, ${marks} (check the sheet)`, Icon: CircleHelp, look: "text-warn-700" };
  const right = q.result_kind === "right";
  return {
    text: `${marked}, ${key}, ${marks}`,
    Icon: right ? CircleCheck : CircleMinus,
    look: right ? "text-accent-700" : "text-bad-600",
  };
}

/** Compact marking-scheme table: criterion, awarded / marks, required lock. */
function MarkingBreakdown({ q }: { q: QuestionEvaluation }) {
  return (
    <div className="mt-3">
      <div className="relative overflow-x-auto">
        <table className="w-full text-left text-dense">
          <caption className="sr-only">Marks awarded per marking-scheme step for question {q.question}</caption>
          <thead className="border-b border-line text-xs text-fg-muted bg-table-head text-table-head-foreground [&_th]:px-2.5 [&_th]:font-bold [&_tr]:text-table-head-foreground">
            <tr>
              <th scope="col" className="py-1.5 pr-2 font-medium">
                Marking step
              </th>
              <th scope="col" className="whitespace-nowrap py-1.5 pl-2 text-right font-medium">
                Awarded
              </th>
            </tr>
          </thead>
          <tbody>
            {q.marking_breakdown.map((m, i) => {
              const missed = m.required && m.marks > 0 && m.awarded < m.marks / 2;
              return (
                <tr key={i} className="border-t border-line-soft">
                  <td className="py-1.5 pr-2 text-fg">
                    {m.criterion}
                    {m.required ? (
                      <span
                        className={cn(
                          "ml-1.5 inline-flex items-center gap-0.5 rounded-tag px-1 py-px text-xs font-medium",
                          missed ? "bg-bad-50 text-bad-600" : "bg-sunken text-fg-muted",
                        )}
                        title="Required step: below 50% of its marks the whole question scores 0"
                      >
                        <Lock className="size-2.5" aria-hidden strokeWidth={1.75} />
                        required{missed ? " - missed" : ""}
                      </span>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap py-1.5 pl-2 text-right tabular-nums text-heading">
                    {fmtNumber(m.awarded, 2)} / {fmtNumber(m.marks, 2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** MCQ card: marked / accepted / marks / page; no transcript or reading-confidence badge (those are in the faculty folds). */
function McqCard({ q, prompt, threshold, isDemo }: { q: QuestionEvaluation; prompt?: string; threshold: number; isDemo: boolean }) {
  const mcq = mcqOutcome(q);
  const answered = Boolean(q.selected_option);
  const hardToRead = !isDemo && !q.review_confirmed && !q.corrected_by_faculty && answered && (q.confidence < threshold || q.selected_option === "UNKNOWN");
  return (
    <DetailPanel id={`q-${q.question}`} titleId={`q-${q.question}-title`} title={`Q${q.question} · ${q.topic}`} icon={CircleHelp} className={cn("print:break-inside-avoid [&>div:first-child_h3]:text-base", scrollMargin)}>
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <OutcomeBadge q={q} />
            {q.bloom_source && q.bloom_source !== "heuristic" ? (
              <BloomBadge level={q.bloom_level} source={q.bloom_source} demonstrated={q.demonstrated_level} size="sm" />
            ) : null}
            {q.corrected_by_faculty ? <Pill className="bg-sunken text-xs text-fg">Corrected after review</Pill> : null}
          </div>
        </div>
        <p className="shrink-0 text-right" title={q.estimated_marks < 0 ? NET_TOTAL_TITLE : undefined}>
          <span className={cn("text-base font-semibold tabular-nums", q.estimated_marks < 0 ? "text-bad-600" : "text-heading")}>
            {fmtMarks(q.estimated_marks)}
          </span>
          <span className="text-sm tabular-nums text-fg-muted"> / {fmtMarks(q.max_marks)}</span>
        </p>
      </header>
      {prompt ? <p className="mt-2 text-sm leading-normal text-fg-muted"><MathText text={prompt} /></p> : null}
      <p className={cn("mt-2 flex items-center gap-1.5 text-sm font-medium", mcq.look)}>
        <mcq.Icon className="size-4 shrink-0" aria-hidden />
        <span className="text-dense tabular-nums">{mcq.text}</span>
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        {!isDemo && q.source_pages.length ? (
          <>
            <span>Page</span>
            {q.source_pages.map((p) => (
              <SourcePageChip key={p} page={p} className="print:hidden" />
            ))}
          </>
        ) : null}
        {hardToRead ? <span className="text-warn-700">Hard to read: may change after teacher review.</span> : null}
      </div>
      {q.marking_note && /examiner/i.test(q.marking_note) ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-warn-700">
          <TriangleAlert className="mt-px size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          {q.marking_note}
        </p>
      ) : null}
    </DetailPanel>
  );
}

function QuestionCard({
  q,
  prompt,
  threshold,
  isDemo,
}: {
  q: QuestionEvaluation;
  prompt?: string;
  threshold: number;
  isDemo: boolean;
}) {
  const { teacher } = useReportView();
  if (q.question_type === "mcq") return <McqCard q={q} prompt={prompt} threshold={threshold} isDemo={isDemo} />;
  const pct = ratioPct(q.estimated_marks, q.max_marks);
  const tone = TONE[toneFor(pct)];
  const ocrTone = TONE[confidenceTone(q.confidence, threshold)];
  const answer = (q.student_answer ?? "").trim();
  const lowOcr = typeof q.confidence === "number" && q.confidence < threshold;
  const negative = q.estimated_marks < 0;

  return (
    <DetailPanel id={`q-${q.question}`} titleId={`q-${q.question}-title`} title={`Q${q.question} · ${q.topic}`} icon={CircleHelp} className={cn("print:break-inside-avoid [&>div:first-child_h3]:text-base", scrollMargin)}>
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <OutcomeBadge q={q} />
            {q.bloom_source && q.bloom_source !== "heuristic" ? (
              <BloomBadge level={q.bloom_level} source={q.bloom_source} demonstrated={q.demonstrated_level} size="sm" />
            ) : null}
            {q.corrected_by_faculty ? <Pill className="bg-sunken text-xs text-fg">Corrected after review</Pill> : null}
            {isDemo ? null : q.source_pages.map((p) => <SourcePageChip key={p} page={p} className="print:hidden" />)}
          </div>
        </div>
        <p className="shrink-0 text-right" title={negative ? NET_TOTAL_TITLE : undefined}>
          <span className={cn("text-base font-semibold tabular-nums", negative ? "text-bad-600" : "text-heading")}>
            {fmtMarks(q.estimated_marks)}
          </span>
          <span className="text-sm tabular-nums text-fg-muted"> / {fmtMarks(q.max_marks)}</span>
          <span className="block text-xs text-fg-muted">marks</span>
        </p>
      </header>

      <MeterBar
        className="mt-3"
        percent={pct}
        label={`Question ${q.question} marks`}
        valueText={`${fmtNumber(q.estimated_marks)} of ${fmtNumber(q.max_marks)} marks`}
        fillClass={tone.fill}
        trackClass="bg-sunken"
        size="sm"
      />

      {prompt ? <p className="mt-3 text-sm leading-normal text-fg-muted"><MathText text={prompt} /></p> : null}

      <div className="mt-3">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-medium text-fg-muted">{isDemo ? "Sample answer" : "Answer as read"}</h4>
          {/* No confidence badge on a blank: there was nothing to read. */}
          {isDemo || !answer ? null : (
            <Pill className={cn("text-xs", ocrTone.pill)}>
              Read with {formatConfidence(q.confidence)} confidence
              {lowOcr ? ", low" : ""}
            </Pill>
          )}
        </div>
        {answer ? (
          <blockquote className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-tag bg-sunken px-3 py-2 text-sm leading-normal text-fg [print-color-adjust:exact] print:max-h-none print:overflow-visible">
            <UncertainText text={answer} words={q.uncertain_words} />
          </blockquote>
        ) : (
          <p className="text-sm text-fg-muted">
            {q.result_kind === "bonus"
              ? "No answer was detected for this question; as a bonus question it still scores full marks."
              : "No answer was detected for this question, so it received zero marks."}
          </p>
        )}
        {q.uncertain_words.length > 0 ? (
          <p className="mt-1 text-xs text-warn-700">
            {q.uncertain_words.length} hard-to-read {q.uncertain_words.length === 1 ? "word" : "words"} underlined (hover
            for the reading confidence).
          </p>
        ) : null}
      </div>

      {teacher && q.marking_breakdown.length > 0 ? <DetailDisclosure summary="Marking Breakdown"><MarkingBreakdown q={q} /></DetailDisclosure> : null}

      {q.marking_note ? (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-warn-700">
        <TriangleAlert className="mt-px size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
        {q.marking_note}
      </p>
      ) : null}

      {q.evidence ? (
        <div className="mt-3">
          <h4 className="mb-1 text-xs font-medium text-fg-muted">Evaluator evidence</h4>
          <p className="text-sm leading-normal text-fg">{q.evidence}</p>
        </div>
      ) : null}

      {q.strengths.length > 0 || q.gaps.length > 0 ? (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {q.strengths.length > 0 ? (
            <>
              <dt className="text-xs font-medium leading-5 text-ok-600">Strengths</dt>
              <dd className="text-fg">
                <ul className="space-y-0.5">
                  {q.strengths.map((s, i) => (
                    <li key={`s-${i}`}>{s}</li>
                  ))}
                </ul>
              </dd>
            </>
          ) : null}
          {q.gaps.length > 0 ? (
            <>
              <dt className="text-xs font-medium leading-5 text-warn-700">Gaps</dt>
              <dd className="text-fg">
                <ul className="space-y-0.5">
                  {q.gaps.map((g, i) => (
                    <li key={`g-${i}`}>{g}</li>
                  ))}
                </ul>
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
    </DetailPanel>
  );
}

const PAGE_SIZE = 5;

function PageButton({
  onClick,
  disabled,
  children,
  label,
}: {
  onClick: () => void;
  disabled: boolean;
  children: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-1 rounded-control border border-line-strong bg-surface px-2.5 text-dense font-medium text-fg transition-colors duration-150 hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40",
        focusRing,
      )}
    >
      {children}
    </button>
  );
}

/** Question cards, 5 at a time; a question asked for by a chip or #q-n opens on its page. */
export function QuestionEvaluationsCard({
  questions,
  prompts,
  threshold,
  isDemo = false,
  submission,
  onChanged,
}: {
  questions: QuestionEvaluation[];
  prompts: Record<number, string>;
  /** Reading-confidence review line (0-1) from the result's extraction block. */
  threshold: number;
  isDemo?: boolean;
  submission?: Submission;
  onChanged?: () => void;
}) {
  const { teacher, area } = useReportView();
  // Self-review is for the student's own scanned uploads only: an online attempt's answers are
  // recorded as submitted, so there is nothing to re-read.
  const own = area === "student" && submission?.origin === "student" && !!submission && onlineTestId(submission) === null;
  const [confirmed, setConfirmed] = useState<Set<number>>(new Set());
  const submissionId = submission?.id;
  // Staff confirmations come from the staff OCR endpoint; the student area never calls it.
  const staffArea = area !== "student";
  useEffect(() => {
    if (!submissionId || isDemo || !staffArea) return;
    let live = true;
    getOcrReview(submissionId).then((data) => {
      if (live) setConfirmed(new Set(data.answers.filter((a) => a.confidence === 1).map((a) => a.question)));
    }).catch(() => {});
    return () => { live = false; };
  }, [submissionId, isDemo, staffArea]);
  const hard = (q: QuestionEvaluation) => !isDemo && !!q.student_answer.trim()
    && (q.confidence < threshold || q.selected_option === "UNKNOWN") && !q.review_confirmed && !confirmed.has(q.question);
  const count = questions.filter(hard).length;
  const sorted = [...questions].sort((a, b) => a.question - b.question);
  const order = sorted.map((q) => q.question);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const [page, setPage] = useState(() => {
    const i = order.indexOf(takePendingQuestion() ?? -1);
    return i < 0 ? 0 : Math.floor(i / PAGE_SIZE);
  });
  const key = order.join(",");

  useEffect(() => {
    const numbers = key.split(",").map(Number);
    const onShow = (e: Event) => {
      const i = numbers.indexOf((e as CustomEvent<number>).detail);
      if (i >= 0) setPage(Math.floor(i / PAGE_SIZE));
    };
    window.addEventListener(SHOW_QUESTION_EVENT, onShow);
    return () => window.removeEventListener(SHOW_QUESTION_EVENT, onShow);
  }, [key]);

  const shown = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const first = shown[0]?.question;
  const last = shown[shown.length - 1]?.question;
  const pager = (where: string) =>
    pages > 1 ? (
      <nav aria-label={`Question pages (${where})`} className="flex flex-wrap items-center gap-2 print:hidden">
        <PageButton onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} label="Previous 5 questions">
          <ChevronLeft className="size-4" aria-hidden strokeWidth={1.75} />
          Previous
        </PageButton>
        <span className="text-dense tabular-nums text-fg">
          Q{first}–Q{last} of {sorted.length}
        </span>
        <PageButton
          onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
          disabled={page >= pages - 1}
          label="Next 5 questions"
        >
          Next
          <ChevronRight className="size-4" aria-hidden strokeWidth={1.75} />
        </PageButton>
      </nav>
    ) : null;

  return (
    <FoldSection
      id="question-cards"
      title="Question Evaluations"
      description={
        isDemo
          ? "Sample answers with the marks for each (no scan, no AI call)."
          : "The marked option, the key and the marks for every question, 5 at a time."
      }
      action={
        <span className="text-sm tabular-nums text-fg-muted">
          {sorted.length} {sorted.length === 1 ? "question" : "questions"}
        </span>
      }
    >
      {sorted.length === 0 ? (
        <p className="py-6 text-sm text-fg-muted">No question-level evaluations were recorded.</p>
      ) : (
        <div className="space-y-3">
          {teacher && count > 0 ? <Pill tone="warn">{count} hard-to-read answers to confirm</Pill> : null}
          {pager("top")}
          <div className="grid grid-cols-1 gap-3 min-[701px]:grid-cols-2 print:grid-cols-2">
            {shown.map((q) => (
              <div key={q.question} className="space-y-2">
                <QuestionCard q={q} prompt={prompts[q.question]} threshold={threshold} isDemo={isDemo} />
                {submission?.status === "COMPLETED" && !isDemo && (own || (teacher && hard(q))) ? (
                  <AnswerCheck q={q} submission={submission} self={own} onChanged={onChanged} />
                ) : null}
              </div>
            ))}
          </div>
          {pager("bottom")}
        </div>
      )}
    </FoldSection>
  );
}
