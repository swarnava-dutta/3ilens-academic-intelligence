"use client";

import { useState } from "react";
import { CircleCheck, ClipboardCheck } from "lucide-react";
import { btn, Notice, Panel } from "@/components/ui";
import type { RubricContent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { isMcq, mcqKeyMode, mcqKeySet } from "./rubric-utils";
import type { RubricSourceState } from "./use-rubric-source";

/** Question links shown per group before "and N more". */
const LINKS_SHOWN = 5;

const jumpCls =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-tag px-1 text-sm font-medium tabular-nums text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-0 sm:min-w-0";

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "+4/−1" for one mark value on every MCQ, else null. */
function schemeText(content: RubricContent): string | null {
  const mcqs = content.questions.filter(isMcq);
  if (!mcqs.length) return null;
  const marks = new Set(mcqs.map((q) => q.max_marks));
  if (marks.size !== 1) return null;
  const [max] = marks;
  const negative = content.marking_policy?.negative_marks ?? 0;
  return negative > 0 ? `+${max}/−${negative}` : `+${max}, no negative marking`;
}

/**
 * One line about the drafted key: "180 questions; Physics, Chemistry, Biology; +4/−1; 178 answers
 * set, 2 bonus".
 */
export function keySummary(content: RubricContent): string {
  const mcqs = content.questions.filter(isMcq);
  const subjects = [...new Set(content.questions.map((q) => q.subject.trim()).filter(Boolean))];
  const bonus = mcqs.filter((q) => mcqKeyMode(q) === "bonus").length;
  const keyed = mcqs.filter((q) => mcqKeyMode(q) !== "bonus" && mcqKeySet(q)).length;
  const descriptive = content.questions.length - mcqs.length;
  const parts = [
    plural(content.questions.length, "question"),
    subjects.length > 1 && subjects.length <= 4 ? subjects.join(", ") : subjects.length > 4 ? plural(subjects.length, "subject") : null,
    schemeText(content),
    mcqs.length ? `${keyed} ${keyed === 1 ? "answer" : "answers"} set${bonus ? `, ${bonus} bonus` : ""}` : null,
    descriptive && mcqs.length ? plural(descriptive, "descriptive question") : null,
  ].filter(Boolean);
  return parts.join("; ");
}

function QuestionLinks({ numbers, onJump }: { numbers: number[]; onJump: (question: number) => void }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? numbers : numbers.slice(0, LINKS_SHOWN);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      {shown.map((n) => (
        <button key={n} type="button" onClick={() => onJump(n)} className={jumpCls} aria-label={`Open question ${n}`}>
          Q{n}
        </button>
      ))}
      {numbers.length > LINKS_SHOWN ? (
        <button type="button" className={jumpCls} onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
          {expanded ? "Show Fewer" : `View All ${numbers.length}`}
        </button>
      ) : null}
    </span>
  );
}

/**
 * "Check the key": after a draft (or an answer-key file applied to it), the summary of the key, the
 * entries worth a look with links that open each question in the editor below, and the one primary
 * action, "Use this key". Sheets added meanwhile wait for it, and it says so.
 */
export function KeyCheck({
  state,
  waitingSheets = 0,
  onJump,
  disabled,
}: {
  state: RubricSourceState;
  /** Sheets queued in the browser until the key is used. */
  waitingSheets?: number;
  onJump: (question: number) => void;
  disabled?: boolean;
}) {
  const { content, draft } = state;
  if (content && state.status === "ready") {
    return (
      <Notice tone="ok">
        <span className="tabular-nums">Checked and in use: {keySummary(content)}.</span>
      </Notice>
    );
  }
  if (!content || (state.status !== "check" && state.status !== "fix")) return null;
  const present = new Set(content.questions.map((q) => q.question));
  const drafted = (draft?.ai_drafted_questions ?? []).filter((n) => present.has(n));
  const mcqs = content.questions.filter(isMcq);
  const several = mcqs.filter((q) => mcqKeyMode(q) === "several").map((q) => q.question);
  const bonus = mcqs.filter((q) => mcqKeyMode(q) === "bonus").map((q) => q.question);
  const fix = state.status === "fix";

  const groups = [
    { label: "Answers the draft worked out (no key printed for them)", numbers: drafted },
    { label: "More than one option accepted", numbers: several },
    { label: "Bonus, full marks to everyone", numbers: bonus },
  ].filter((g) => g.numbers.length);

  return (
    <Panel titleId="key-check-title" title="Check The Key" icon={ClipboardCheck}>
      <p className="mt-1 text-sm tabular-nums text-heading">{keySummary(content)}.</p>

      {fix ? (
        <Notice tone="warn" className="mt-2">
            Set {state.fixCount === 1 ? "this" : `these ${state.fixCount}`} in the key below before it can be used:{" "}
            {state.fixList}.
        </Notice>
      ) : groups.length ? (
        <dl className="mt-2 space-y-1 text-sm">
          {groups.map((g) => (
            <div key={g.label} className="flex flex-col gap-x-2 sm:flex-row sm:items-baseline">
              <dt className="shrink-0 text-fg-muted">
                {g.label} ({g.numbers.length}):
              </dt>
              <dd className="min-w-0">
                <QuestionLinks numbers={g.numbers} onJump={onJump} />
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 flex items-start gap-2 text-sm text-fg-muted">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" strokeWidth={1.75} aria-hidden />
          Every answer was read from the key. Nothing is marked for a second look.
        </p>
      )}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={state.acceptKey}
          disabled={fix || disabled}
          className={cn(btn.primary, "w-full sm:w-auto")}
          aria-describedby="key-check-note"
        >
          Use this key
        </button>
        <p id="key-check-note" className="text-xs text-fg-muted" role="status">
          {waitingSheets > 0
            ? `${plural(waitingSheets, "sheet")} ${waitingSheets === 1 ? "is" : "are"} waiting and ${waitingSheets === 1 ? "goes" : "go"} for grading once you use this key.`
            : "No sheet is graded until you use this key. Sheets you add meanwhile wait."}
        </p>
      </div>
    </Panel>
  );
}
