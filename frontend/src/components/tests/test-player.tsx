"use client";

import { CircleHelp, LayoutGrid, ListChecks, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, ConfirmDialog, Dialog, RadioGroup, Tag, focusRing, panel, tab, tabList } from "@/components/ui";
import type { MockQuestion } from "@/lib/types";
import { cn } from "@/lib/utils";
import { clock, letter, optionSlots, pyqLabel, sectionsOf } from "./format";
import { MathText } from "./math-text";
import { Figures, QuestionStem } from "./question-view";
import { SubjectDot } from "./section-pills";
import type { Attempt } from "./use-attempt";

export type SubmitReason = "submitted" | "time_up";

/** The five question states of the NTA exam screen. */
type QState = "not_visited" | "not_answered" | "answered" | "marked" | "answered_marked";

const STATE_LABEL: Record<QState, string> = {
  not_visited: "Not visited",
  not_answered: "Not answered",
  answered: "Answered",
  marked: "Marked for review",
  answered_marked: "Answered and marked for review",
};

/** Answered green, not answered a red outline, not visited neutral, marked violet, answered and marked blue. */
const STATE_CLASS: Record<QState, string> = {
  not_visited: "border-line bg-line-soft text-fg",
  not_answered: "border-bad-600 bg-surface text-bad-700",
  answered: "border-ok-600 bg-ok-600 text-white",
  marked: "border-answer-blank bg-answer-blank text-heading",
  answered_marked: "border-2 border-answer-blank bg-primary text-white",
};

const STATES: QState[] = ["answered", "not_answered", "not_visited", "marked", "answered_marked"];

const MINUTE = 60_000;

/** "10 minutes left" once each threshold is crossed (only thresholds shorter than the test). */
function announcement(remainingMs: number, durationMs: number): string {
  for (const m of [1, 5, 10]) {
    if (remainingMs <= m * MINUTE && durationMs > m * MINUTE) return `${m} ${m === 1 ? "minute" : "minutes"} left`;
  }
  return "";
}

/**
 * One timed attempt in the NTA style: section tabs with progress, the question as text with its
 * figures (the printed question under "View original"), the options as full-width radio cards (one
 * answer per question), "Save and next", "Mark for review and next", "Clear response", "Previous", a
 * question palette with the five NTA states, and the timer. Answers save as they are picked (the
 * attempt keeps them in sessionStorage). At 390 px the timer and a "Questions" sheet stick to the top
 * and the two main actions to the bottom.
 *
 * Answers freeze once the response set is locked (submit confirmed, time up, or while submitting),
 * and an answer picked after time ran out is refused even before the next clock tick.
 */
export function TestPlayer({
  questions,
  attempt,
  onSubmit,
  submitting = false,
  submitError = null,
  onBackToTest,
}: {
  questions: MockQuestion[];
  attempt: Attempt;
  /** Submit the locked response set. Called after the confirm, or once by itself when time runs out. */
  onSubmit: (reason: SubmitReason) => void;
  submitting?: boolean;
  submitError?: string | null;
  /** Give the answers back after a failed submit (only while time is left). */
  onBackToTest?: () => void;
}) {
  const { draft, update, remainingMs, expiredNow } = attempt;
  const [confirming, setConfirming] = useState(false);
  const [sheet, setSheet] = useState(false);
  const fired = useRef(false);
  const timeUp = Boolean(draft) && remainingMs <= 0;

  useEffect(() => {
    if (timeUp && draft && !draft.submitted && !fired.current) {
      fired.current = true;
      onSubmit("time_up");
    }
  }, [timeUp, draft, onSubmit]);

  /** When the test starts (or a saved attempt comes back), focus moves to the question, not to <body>. */
  const ready = Boolean(draft) && questions.length > 0;
  useEffect(() => {
    if (ready) document.getElementById("tp-question")?.focus({ preventScroll: true });
  }, [ready]);

  if (!draft || !questions.length) return null;
  const d = draft;

  const answers = draft.submitted ?? draft.answers;
  const marked = new Set(draft.marked);
  const visited = new Set([...draft.visited, questions[draft.current]?.qid]);
  const current = Math.min(draft.current, questions.length - 1);
  const q = questions[current];
  const chosen = answers[q.qid]?.[0] ?? null;
  const locked = Boolean(draft.submitted) || submitting || timeUp;
  const sections = sectionsOf(questions);
  const isAnswered = (qid: string) => Boolean(answers[qid]?.length);
  const stateOf = (qid: string): QState => {
    const a = isAnswered(qid);
    if (marked.has(qid)) return a ? "answered_marked" : "marked";
    if (a) return "answered";
    return visited.has(qid) ? "not_answered" : "not_visited";
  };
  const counts = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<QState, number>;
  for (const x of questions) counts[stateOf(x.qid)] += 1;
  const answered = questions.filter((x) => isAnswered(x.qid)).length;
  const markedCount = draft.marked.length;
  const last = current === questions.length - 1;
  const remainingText = clock(remainingMs / 1000);
  const tone =
    remainingMs <= MINUTE && d.durationMs > MINUTE
      ? "text-danger"
      : remainingMs <= 10 * MINUTE && d.durationMs > 10 * MINUTE
        ? "text-warning"
        : "text-heading";
  const slots: string[] = q.figure_slots;

  /** Refuse a change once time is up, even before the next tick shows it. */
  function guard(): boolean {
    if (locked) return false;
    if (expiredNow()) {
      if (!fired.current) {
        fired.current = true;
        onSubmit("time_up");
      }
      return false;
    }
    return true;
  }

  /** Show question i. From the palette or a section tab, focus moves to the question; the step buttons keep it. */
  function go(i: number, patch: { marked?: string[] } = {}, focus = false) {
    const next = Math.max(0, Math.min(questions.length - 1, i));
    update({
      ...patch,
      current: next,
      visited: [...new Set([...d.visited, q.qid, questions[next].qid])],
    });
    setSheet(false);
    const article = document.getElementById("tp-question");
    if (focus) article?.focus({ preventScroll: true });
    article?.scrollIntoView({ block: "nearest" });
  }

  function pick(l: string) {
    if (!guard()) return;
    update({ answers: { ...d.answers, [q.qid]: [l] } });
  }

  function clearResponse() {
    if (!guard()) return;
    update({ answers: { ...d.answers, [q.qid]: [] } });
  }

  function saveAndNext() {
    if (last) setConfirming(true);
    else go(current + 1);
  }

  function toggleMark() {
    if (!guard()) return;
    if (marked.has(q.qid)) {
      update({ marked: d.marked.filter((x) => x !== q.qid) });
      return;
    }
    const next = [...d.marked, q.qid];
    if (last) update({ marked: next });
    else go(current + 1, { marked: next });
  }

  const timer = (big: boolean) => (
    <div
      className={cn(
        "flex items-center",
        big ? "gap-3 rounded-panel border border-accent-50 bg-kpi px-3 py-3" : "gap-2",
      )}
    >
      <Timer className={cn("shrink-0 text-kpi-icon", big ? "size-[30px]" : "size-5")} strokeWidth={1.75} aria-hidden />
      <div className="min-w-0">
        <p className={cn("text-xs", big ? "font-bold text-heading" : "text-fg-muted")}>Time left</p>
        <p
          role="timer"
          aria-label={`Time left ${remainingText}`}
          className={cn("whitespace-nowrap tabular-nums", big ? "text-figure font-extrabold tracking-[-0.04em]" : "text-lg font-bold", tone)}
        >
          {remainingText}
        </p>
      </div>
    </div>
  );

  const saveStatus = d.serverSession ? (
    <p role="status" className="text-xs text-fg-muted">
      {attempt.serverSaved && d.serverSavedAt
        ? `Saved ${new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(new Date(d.serverSavedAt))}`
        : "Not saved to the server yet: your answers are kept on this device"}
    </p>
  ) : null;

  const legend = (
    <ul className="grid grid-cols-1 gap-1.5 text-xs text-fg-muted sm:grid-cols-2 min-[1101px]:grid-cols-1">
      {STATES.map((s) => (
        <li key={s} className="flex items-center gap-2">
          <span
            className={cn(
              "inline-grid h-5 min-w-7 shrink-0 place-items-center rounded-tag border px-1 text-xs tabular-nums",
              STATE_CLASS[s],
            )}
            aria-hidden
          >
            {counts[s]}
          </span>
          <span>
            {STATE_LABEL[s]}
            <span className="sr-only">: {counts[s]}</span>
          </span>
        </li>
      ))}
    </ul>
  );

  const palette = (
    <div className="space-y-3">
      {sections.map(([name, idx]) => (
        <div key={name}>
          <h3 title={name} className="mb-1.5 flex min-w-0 items-center gap-1.5 text-xs font-bold text-heading">
            <SubjectDot section={name} />
            <span className="min-w-0 truncate">{name}</span>
            <span className="shrink-0 font-normal whitespace-nowrap tabular-nums text-fg-muted">
              {idx.filter((i) => isAnswered(questions[i].qid)).length}/{idx.length}
            </span>
          </h3>
          <div className="grid grid-cols-6 gap-1.5 p-1 sm:grid-cols-8 min-[1101px]:grid-cols-6">
            {idx.map((i) => {
              const s = stateOf(questions[i].qid);
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => go(i, {}, true)}
                  aria-label={`Question ${i + 1}: ${STATE_LABEL[s].toLowerCase()}`}
                  aria-current={i === current ? "step" : undefined}
                  className={cn(
                    "h-11 rounded-control border text-xs font-semibold tabular-nums transition-colors duration-150 ease-out min-[1101px]:h-9",
                    focusRing,
                    STATE_CLASS[s],
                    i === current && "outline-2 outline-offset-2 outline-heading",
                  )}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  const submitBody = (
    <div className="space-y-2">
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
        <dt>Answered</dt>
        <dd className="text-right tabular-nums">{answered}</dd>
        <dt>Not answered</dt>
        <dd className="text-right tabular-nums">{questions.length - answered}</dd>
        <dt>Marked for review</dt>
        <dd className="text-right tabular-nums">{markedCount}</dd>
      </dl>
      <p className="text-fg-muted">
        Your answers are locked when you submit. Marked questions count as they are: answered ones are scored, the
        others are not.
      </p>
    </div>
  );

  return (
    <div className="grid min-w-0 gap-4 min-[1101px]:grid-cols-[minmax(0,1fr)_17rem] min-[1101px]:items-start">
      <p aria-live="polite" className="sr-only">
        Question {current + 1} of {questions.length}
      </p>
      <p role="status" className="sr-only">
        {announcement(remainingMs, draft.durationMs)}
      </p>

      {/* Phone and tablet: timer, progress and the question sheet stay at the top. */}
      <div className="sticky top-[var(--shell-top,0px)] z-20 -mx-4 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-canvas px-4 py-2 sm:-mx-6 sm:px-6 min-[1101px]:hidden">
        <div className="mr-auto min-w-0 flex-1 basis-24">{timer(false)}{saveStatus}</div>
        <p className="shrink-0 text-dense whitespace-nowrap tabular-nums text-fg-muted">
          {answered}/{questions.length} answered
        </p>
        <Button size="sm" icon={ListChecks} onClick={() => setSheet(true)}>
          Questions
        </Button>
      </div>


      <div className="min-w-0 space-y-4 min-[1101px]:col-start-1 min-[1101px]:row-start-1">
        {sections.length > 1 ? (
          <nav aria-label="Sections" className={tabList}>
            {sections.map(([name, idx]) => {
              const active = idx.includes(current);
              const done = idx.filter((i) => isAnswered(questions[i].qid)).length;
              return (
                <button
                  key={name}
                  type="button"
                  title={`${name}: ${done} of ${idx.length} answered`}
                  aria-label={`${name}: ${done} of ${idx.length} answered`}
                  aria-current={active ? "true" : undefined}
                  onClick={() => go(idx.find((i) => !isAnswered(questions[i].qid)) ?? idx[0], {}, true)}
                  className={cn(
                    tab,
                    "gap-1.5 whitespace-nowrap",
                    active && "border-transparent bg-tab-active text-white shadow-[inset_0_-3px_0_var(--color-tab-underline)]",
                  )}
                >
                  <SubjectDot section={name} className={cn(active && "ring-2 ring-white/70")} />
                  <span className="min-w-0 max-w-full truncate">{name}</span>
                  <span className={cn("shrink-0 font-normal whitespace-nowrap tabular-nums", active ? "text-on-ink-muted" : "text-fg-muted")}>
                    {done}/{idx.length}
                  </span>
                </button>
              );
            })}
          </nav>
        ) : null}

        <article
          id="tp-question"
          tabIndex={-1}
          aria-labelledby="tp-question-title"
          className={cn(panel, focusRing, "scroll-mt-32 p-3 sm:p-4 min-[1101px]:scroll-mt-4")}
        >
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-b border-line-soft pb-2">
            <h2 id="tp-question-title" className="flex max-w-[38ch] items-center gap-2 text-base font-bold tracking-[-0.02em] text-balance text-heading">
              <CircleHelp className="size-5 shrink-0 text-kpi-icon" strokeWidth={1.75} aria-hidden />
              Question {current + 1} of {questions.length}
            </h2>
            {marked.has(q.qid) ? <Tag className="bg-answer-blank text-heading">Marked for review</Tag> : null}
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-dense text-fg-muted">
            <span className="inline-flex items-center gap-1.5 font-semibold text-heading">
              <SubjectDot section={q.section} />
              {q.section}
            </span>
            {q.chapter ? <span>· {q.chapter}</span> : null}
            <span>· {pyqLabel(q)}</span>
          </p>

          <QuestionStem q={q} number={current + 1} className="mt-4" />

          <RadioGroup<string>
            key={q.qid}
            label={`Your answer to question ${current + 1}`}
            hideLabel
            name={`answer-${q.qid}`}
            value={chosen}
            onChange={pick}
            variant="card"
            disabled={locked}
            className="mt-4"
            options={optionSlots(q).map((text, i) => {
              const l = letter(i);
              const hasFigure = slots.includes(l);
              return {
                value: l,
                label: (
                  <span className="flex min-w-0 items-start gap-3">
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full border text-sm font-bold",
                        chosen === l ? "border-primary bg-primary text-white" : "border-line bg-sunken text-heading",
                      )}
                    >
                      {l}
                      <span className="sr-only">.</span>
                    </span>
                    <span className="min-w-0 break-words pt-0.5 text-[0.9375rem] font-normal text-fg">
                      {text.trim() ? (
                        <MathText text={text} />
                      ) : hasFigure ? null : (
                        <span className="text-fg-muted">Option {l} as printed above</span>
                      )}
                      <Figures q={q} slot={l} number={current + 1} className="mt-1" />
                    </span>
                  </span>
                ),
              };
            })}
          />

          <div className="mt-4 flex flex-wrap gap-2 border-t border-line-soft pt-3">
            <Button onClick={() => go(current - 1)} disabled={current === 0}>
              Previous
            </Button>
            <Button onClick={clearResponse} disabled={locked || !chosen}>
              Clear response
            </Button>
          </div>
        </article>

        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap gap-2 border-t border-line bg-canvas px-4 py-2 sm:-mx-6 sm:px-6 min-[1101px]:static min-[1101px]:mx-0 min-[1101px]:border-0 min-[1101px]:bg-transparent min-[1101px]:p-0">
          <Button className="min-w-0 flex-1 basis-auto sm:flex-none" title={marked.has(q.qid) ? "Remove review mark" : last ? "Mark for review" : "Mark for review and next"} onClick={toggleMark} disabled={locked}>
            {marked.has(q.qid) ? "Remove review mark" : last ? "Mark for review" : "Mark for review and next"}
          </Button>
          <Button variant="primary" className="flex-1 basis-auto sm:flex-none" onClick={saveAndNext} disabled={locked}>
            {last ? "Save and submit" : "Save and next"}
          </Button>
        </div>
      </div>

      {/* After the question in reading order (the grid draws it on the right), so keyboard and screen-reader
          users reach the question and its options first. */}
      <aside
        aria-label="Time and questions"
        className="hidden min-[1101px]:sticky min-[1101px]:top-[calc(var(--shell-top,0px)+1rem)] min-[1101px]:col-start-2 min-[1101px]:row-start-1 min-[1101px]:block"
      >
        <div className={cn(panel, "space-y-3 p-3")}>
          {timer(true)}
          {saveStatus}
          <div className="space-y-1.5">
            <p className="text-dense tabular-nums text-fg-muted">
              {answered} of {questions.length} answered
              {markedCount ? `, ${markedCount} marked for review` : ""}
            </p>
            <div aria-hidden className="h-[9px] overflow-hidden rounded-control bg-line [print-color-adjust:exact]">
              <div className="h-full rounded-control bg-track" style={{ width: `${(answered / questions.length) * 100}%` }} />
            </div>
          </div>
          <Button className="w-full" onClick={() => setConfirming(true)} disabled={locked}>
            Submit test
          </Button>
          <p aria-hidden className="flex items-center gap-2 border-b border-line-soft pb-1.5 text-sm font-bold tracking-[-0.02em] text-heading">
            <LayoutGrid className="size-4 shrink-0 text-kpi-icon" strokeWidth={1.75} />
            Question Palette
          </p>
          {legend}
          <div className="max-h-[calc(100dvh-var(--shell-top,0px)-29rem)] min-h-40 overflow-y-auto pr-1">{palette}</div>
        </div>
      </aside>

      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        variant="drawer"
        title="Questions"
        description={`${answered} of ${questions.length} answered`}
      >
        <div className="space-y-4">
          {legend}
          {palette}
          <Button
            className="w-full"
            disabled={locked}
            onClick={() => {
              setSheet(false);
              setConfirming(true);
            }}
          >
            Submit test
          </Button>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirming || (submitting && !draft.timeUp) || Boolean(submitError && draft.submitted && !draft.timeUp)}
        onClose={() => {
          setConfirming(false);
          if (submitError && onBackToTest) onBackToTest();
        }}
        title={submitError ? "Your answers were not submitted" : "Submit the test?"}
        body={submitBody}
        confirmLabel={submitError ? "Try again" : "Submit test"}
        cancelLabel={submitError ? "Back to the test" : "Keep answering"}
        busy={submitting}
        error={submitError ? `${submitError} Your answers are kept on this device.` : undefined}
        onConfirm={() => {
          setConfirming(false);
          onSubmit("submitted");
        }}
      />
    </div>
  );
}
