"use client";

import { useEffect, useId, useState } from "react";
import { AlertTriangle, ChevronDown, ClipboardList, Info, Plus, Settings2, Trash2 } from "lucide-react";
import { Notice, Panel, Segmented, Tag, buttonClass, field, label as uiLabel } from "@/components/ui";
import type { MarkingPolicy, RubricContent, RubricQuestion } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AnswerKeyImport } from "./answer-key-import";
import { AnswerKeyTable } from "./answer-key-table";
import { BloomField } from "./bloom-field";
import { MarkingPolicyFields } from "./marking-policy-fields";
import { QuestionMarkingFields, QuestionTypeField } from "./question-marking-fields";
import {
  ANSWER_KEY_VIEW_THRESHOLD,
  MAX_PAPER_CODE,
  MAX_RUBRIC_QUESTIONS,
  OPTION_LETTERS,
  STALE_AFTER_KEY,
  acceptedLetters,
  blankQuestion,
  compareContents,
  isMcq,
  mcqKeyMode,
  settledKeyWarning,
  totalMarks,
  validateContent,
} from "./rubric-utils";

/** Warnings shown before "Show all N". */
const WARNINGS_SHOWN = 5;
/** Rows per "Show more" step of the full list on long papers. */
const FULL_LIST_STEP = 5;

type EditorView = "key" | "full";

/** The shared field (44 px on phones); textareas grow with their rows. */
const fieldClass = field;
const areaClass = cn(field, "h-auto resize-y py-2 sm:h-auto");

const labelClass = cn(uiLabel, "mb-1 block");

function numberValue(value: number): number | "" {
  return Number.isFinite(value) ? value : "";
}

function parseNumber(text: string): number {
  return text.trim() === "" ? Number.NaN : Number(text);
}

const VIEW_OPTIONS: { value: EditorView; label: string }[] = [
  { value: "key", label: "Answer key" },
  { value: "full", label: "All questions" },
];

interface RubricDraftEditorProps {
  value: RubricContent;
  onChange: (next: RubricContent) => void;
  /** Question numbers whose answer key was drafted by AI (teacher review pending). */
  aiDrafted?: number[];
  warnings?: string[];
  disabled?: boolean;
  /** Original content: questions that differ are marked "changed" / "new". */
  baseline?: RubricContent | null;
  /** The answer-key file behind the content now (intake): an import's Undo restores it. */
  keyFile?: File | null;
  /** An answer-key file was applied with "Apply answer key from file" (or its Undo restored the earlier one). */
  onKeyFile?: (file: File | null) => void;
  /**
   * Open one question (a jump link from "Check the key"): its editor on the answer-key table, or its
   * row in the full list. A new serial jumps again to the same question.
   */
  jump?: { question: number; serial: number } | null;
  /**
   * student: a student checking the key of their own solved paper. Only the answers show (the
   * answer-key table, with question text and the answer when a row opens); the marking policy,
   * question types, Bloom levels, mark steps, effort and the key's name stay staff tools.
   */
  audience?: "staff" | "student";
}

/**
 * Editable review table for a rubric draft or a new rubric version: question text, topic,
 * subject, chapter, marks, criteria (one per line), effort hours and expected answer. Rubrics with
 * MCQs can take their key from a separate answer-key file (AnswerKeyImport).
 */
export function RubricDraftEditor({
  value,
  onChange,
  aiDrafted = [],
  warnings = [],
  disabled,
  baseline,
  keyFile,
  onKeyFile,
  jump = null,
  audience = "staff",
}: RubricDraftEditorProps) {
  const ids = useId();
  const student = audience === "student";
  const issues = validateContent(value);
  const diff = baseline ? compareContents(baseline, value) : null;
  // Keys set from a separate answer-key file are no longer the AI's draft.
  const [keyedFromFile, setKeyedFromFile] = useState<number[]>([]);
  const drafted = new Set(aiDrafted.filter((n) => !keyedFromFile.includes(n)));
  // Long papers (a full NEET paper has 180 MCQs) open on the dense answer-key table; a student always
  // reviews the key there.
  const large = student || value.questions.length > ANSWER_KEY_VIEW_THRESHOLD;
  const [view, setView] = useState<EditorView>(large ? "key" : "full");
  const [editing, setEditing] = useState<number | null>(null);
  const [fullLimit, setFullLimit] = useState(FULL_LIST_STEP);
  const [allWarnings, setAllWarnings] = useState(false);
  // A jump link: open that question (adjusted while rendering, not in an effect).
  const [seenJump, setSeenJump] = useState(0);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  if (jump && jump.serial !== seenJump) {
    setSeenJump(jump.serial);
    const index = value.questions.findIndex((q) => q.question === jump.question);
    if (index >= 0) {
      if (large) {
        setView("key");
        setEditing(index);
      } else {
        setFullLimit((limit) => Math.max(limit, index + 1));
        setFocusIndex(index);
      }
    }
  }
  // Full list: bring the question's first field into view and focus it.
  useEffect(() => {
    if (focusIndex === null) return;
    const el = document.getElementById(`${ids}-q${focusIndex}-num`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  }, [focusIndex, seenJump, ids]);
  const showKey = large && view === "key";
  const shownQuestions = value.questions.slice(0, fullLimit);
  // After a key import the draft's missing-key / validation warnings are stale (the live checks
  // above the table show what is still missing), as the server drops them for a key_file.
  const currentWarnings = keyedFromFile.length ? warnings.filter((w) => !STALE_AFTER_KEY.test(w)) : warnings;
  // "More than one accepted answer" / "bonus" warnings are informational once every question they
  // list is keyed that way in the draft; the ones still to act on come first.
  const rankedWarnings = currentWarnings
    .map((text) => ({ text, settled: settledKeyWarning(text, value) }))
    .sort((a, b) => Number(a.settled) - Number(b.settled));
  const openWarnings = rankedWarnings.filter((w) => !w.settled).length;
  const shownWarnings = allWarnings ? rankedWarnings : rankedWarnings.slice(0, WARNINGS_SHOWN);
  const hasMcqs = value.questions.some(isMcq);

  function update(index: number, patch: Partial<RubricQuestion>) {
    onChange({
      ...value,
      questions: value.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)),
    });
  }

  function remove(index: number) {
    setEditing(null);
    onChange({ ...value, questions: value.questions.filter((_, i) => i !== index) });
  }

  function add() {
    onChange({ ...value, questions: [...value.questions, blankQuestion(value.questions, value.subject)] });
    // On the answer-key table, open the new question's editor; on a long full list, show it.
    if (showKey) setEditing(value.questions.length);
    else setFullLimit(value.questions.length + 1);
  }

  function questionRow(index: number) {
    const q = value.questions[index];
    if (student) {
      return (
        <StudentQuestionRow
          key={index}
          idPrefix={`${ids}-q${index}`}
          question={q}
          problems={issues.byIndex[index] ?? []}
          disabled={disabled}
          onChange={(patch) => update(index, patch)}
        />
      );
    }
    return (
      <QuestionRow
        key={index}
        idPrefix={`${ids}-q${index}`}
        question={q}
        policy={value.marking_policy}
        problems={issues.byIndex[index] ?? []}
        aiDrafted={drafted.has(q.question)}
        changeTag={diff?.added.includes(q.question) ? "new" : diff?.changed.includes(q.question) ? "changed" : null}
        disabled={disabled}
        onChange={(patch) => update(index, patch)}
        onRemove={value.questions.length > 1 ? () => remove(index) : undefined}
      />
    );
  }

  return (
    <Panel title={student ? "Check Answers" : "Answer Key Editor"} icon={ClipboardList} bodyClassName="space-y-4">
      {student ? null : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label htmlFor={`${ids}-name`} className={labelClass}>
              Answer key name
            </label>
            <input
              id={`${ids}-name`}
              className={fieldClass}
              value={value.name}
              maxLength={200}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder="e.g. NEET Mock-08, Genetics"
            />
          </div>
          <div>
            <label htmlFor={`${ids}-subject`} className={labelClass}>
              Subject <span className="normal-case text-fg-muted">(optional)</span>
            </label>
            <input
              id={`${ids}-subject`}
              className={fieldClass}
              value={value.subject}
              maxLength={100}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, subject: e.target.value })}
              placeholder="Biology / Mixed"
            />
          </div>
          <div>
            <label htmlFor={`${ids}-paper-code`} className={labelClass}>
              Paper code / set <span className="normal-case text-fg-muted">(optional)</span>
            </label>
            <input
              id={`${ids}-paper-code`}
              className={fieldClass}
              value={value.paper_code ?? ""}
              maxLength={MAX_PAPER_CODE}
              disabled={disabled}
              aria-describedby={`${ids}-paper-code-hint`}
              onChange={(e) => {
                const next: RubricContent = { ...value, paper_code: e.target.value };
                if (!e.target.value) delete next.paper_code;
                onChange(next);
              }}
              placeholder="e.g. Code A, Set 2"
            />
            <p id={`${ids}-paper-code-hint`} className="sr-only">
              Printed papers of another code or set are flagged at intake.
            </p>
          </div>
        </div>
      )}

      {student ? null : (
        <MarkingPolicyFields
          value={value.marking_policy}
          disabled={disabled}
          onChange={(policy) => {
            const next: RubricContent = { ...value };
            if (policy) next.marking_policy = policy;
            else delete next.marking_policy;
            onChange(next);
          }}
        />
      )}

      {hasMcqs && !student ? (
        <AnswerKeyImport
          value={value}
          onChange={onChange}
          keyed={keyedFromFile}
          onKeyed={setKeyedFromFile}
          keyFile={keyFile}
          onKeyFile={onKeyFile}
          disabled={disabled}
        />
      ) : null}

      {currentWarnings.length > 0 ? (
        <Notice tone={openWarnings > 0 ? "warn" : "info"}>
          <ul className="space-y-1 text-sm">
            {shownWarnings.map((w, i) =>
              w.settled ? (
                <li key={i} className="flex items-start gap-2 text-fg-muted">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden />
                  <span className="min-w-0 break-words">
                    {w.text} <span className="text-xs font-medium text-success">Now set in the draft.</span>
                  </span>
                </li>
              ) : (
                <li key={i} className="flex items-start gap-2 text-warning">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn-500" aria-hidden />
                  <span className="min-w-0 break-words">{w.text}</span>
                </li>
              ),
            )}
          </ul>
          {currentWarnings.length > WARNINGS_SHOWN ? (
            <button
              type="button"
              onClick={() => setAllWarnings((v) => !v)}
              aria-expanded={allWarnings}
              className="mt-1 inline-flex min-h-11 items-center gap-1 rounded-tag sm:min-h-0 text-xs font-medium text-warning underline underline-offset-2 hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {allWarnings ? "Show fewer" : `Show all ${currentWarnings.length}`}
            </button>
          ) : null}
        </Notice>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fg-muted">
        <div className="flex min-w-0 items-center gap-4">
          <span><strong className="block text-figure font-extrabold text-heading">{value.questions.length}</strong>Questions</span>
          <span><strong className="block text-figure font-extrabold text-heading">{totalMarks(value)}</strong>Total Marks</span>
        </div>
        {drafted.size > 0 ? (
          <span className="inline-flex items-center gap-1 text-fg-muted">
            {drafted.size} drafted {drafted.size === 1 ? "answer" : "answers"}: {student ? "check against your paper" : "needs teacher check"}
          </span>
        ) : null}
        {diff ? (
          <span>
            {diff.changed.length} changed, {diff.added.length} added, {diff.removed.length} removed
          </span>
        ) : null}
      </div>

      {large && !student ? (
        <Segmented<EditorView>
          label="Draft view"
          value={view}
          onChange={(next) => {
            setView(next);
            setEditing(null);
          }}
          options={VIEW_OPTIONS}
        />
      ) : null}

      {showKey ? (
        <AnswerKeyTable
          questions={value.questions}
          problems={issues.byIndex}
          drafted={drafted}
          disabled={disabled}
          onChange={update}
          editing={editing !== null && editing < value.questions.length ? editing : null}
          onEdit={setEditing}
          renderEditor={(index) => <ol>{questionRow(index)}</ol>}
          student={student}
        />
      ) : (
        <>
          {/* Column header (desktop) */}
          <div
            className="hidden grid-cols-[4.5rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_4.5rem_4.5rem_2.25rem] gap-2 rounded-t-control bg-table-head px-3 py-2 text-xs font-bold text-table-head-foreground lg:grid"
            aria-hidden
          >
            <span>Q #</span>
            <span>Topic</span>
            <span>Subject</span>
            <span>Chapter</span>
            <span>Marks</span>
            <span>Study hours</span>
            <span />
          </div>

          <ol className="divide-y divide-border-soft border-y border-border-soft">{shownQuestions.map((_, index) => questionRow(index))}</ol>

          {fullLimit < value.questions.length ? (
            <button
              type="button"
              onClick={() => setFullLimit((n) => n + FULL_LIST_STEP)}
              className={buttonClass("secondary", "sm")}
            >
              Show {Math.min(FULL_LIST_STEP, value.questions.length - fullLimit)} more (
              {value.questions.length - fullLimit} not shown)
            </button>
          ) : null}
        </>
      )}

      {diff && diff.removed.length > 0 ? (
        <p className="text-xs text-danger">Removed from the previous version: {diff.removed.map((n) => `Q${n}`).join(", ")}</p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {student ? null : (
          <button
            type="button"
            onClick={add}
            disabled={disabled || value.questions.length >= MAX_RUBRIC_QUESTIONS}
            className={buttonClass("secondary", "md")}
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add question
          </button>
        )}
        {issues.count > 0 ? (
          <p className="text-xs text-danger" role="status">
            {issues.general.join(" ")} {Object.keys(issues.byIndex).length === 1 ? "1 question needs fixing." : Object.keys(issues.byIndex).length > 1 ? `${Object.keys(issues.byIndex).length} questions need fixing.` : ""}
          </p>
        ) : (
          <p className="text-xs text-success">
            {student ? "Every question has an answer and marks." : "Every question has a topic, marks, criteria and an expected answer."}
          </p>
        )}
      </div>
    </Panel>
  );
}

function QuestionRow({
  idPrefix,
  question: q,
  policy,
  problems,
  aiDrafted,
  changeTag,
  disabled,
  onChange,
  onRemove,
}: {
  idPrefix: string;
  question: RubricQuestion;
  policy: MarkingPolicy | undefined;
  problems: string[];
  aiDrafted: boolean;
  changeTag: "new" | "changed" | null;
  disabled?: boolean;
  onChange: (patch: Partial<RubricQuestion>) => void;
  onRemove?: () => void;
}) {
  const mcq = isMcq(q);
  const [showAnswer, setShowAnswer] = useState(aiDrafted || (!mcq && !q.expected_answer));
  const criteriaText = (q.grading_criteria ?? []).join("\n");

  return (
    <li
      className={cn(
        "border-l-2 py-3 pl-3",
        problems.length ? "border-bad-600" : changeTag ? "border-warn-500" : "border-transparent",
      )}
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[4.5rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_4.5rem_4.5rem_2.25rem] lg:items-end">
        <div>
          <label htmlFor={`${idPrefix}-num`} className={cn(labelClass, "lg:sr-only")}>
            Q #
          </label>
          <input
            id={`${idPrefix}-num`}
            type="number"
            min={1}
            max={1000}
            step={1}
            className={fieldClass}
            value={numberValue(q.question)}
            disabled={disabled}
            onChange={(e) => onChange({ question: parseNumber(e.target.value) })}
          />
        </div>
        <div className="col-span-2 sm:col-span-2 lg:col-span-1">
          <label htmlFor={`${idPrefix}-topic`} className={cn(labelClass, "lg:sr-only")}>
            Topic
          </label>
          <input
            id={`${idPrefix}-topic`}
            className={fieldClass}
            value={q.topic}
            maxLength={200}
            disabled={disabled}
            onChange={(e) => onChange({ topic: e.target.value })}
            placeholder="e.g. Mendelian inheritance"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-subject`} className={cn(labelClass, "lg:sr-only")}>
            Subject
          </label>
          <input
            id={`${idPrefix}-subject`}
            className={fieldClass}
            value={q.subject}
            maxLength={100}
            disabled={disabled}
            onChange={(e) => onChange({ subject: e.target.value })}
            placeholder="Biology"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-chapter`} className={cn(labelClass, "lg:sr-only")}>
            Chapter
          </label>
          <input
            id={`${idPrefix}-chapter`}
            className={fieldClass}
            value={q.chapter ?? ""}
            maxLength={200}
            disabled={disabled}
            onChange={(e) => onChange({ chapter: e.target.value })}
            placeholder="optional"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-marks`} className={cn(labelClass, "lg:sr-only")}>
            Marks
          </label>
          <input
            id={`${idPrefix}-marks`}
            type="number"
            min={0.5}
            step={0.5}
            className={fieldClass}
            value={numberValue(q.max_marks)}
            disabled={disabled}
            onChange={(e) => onChange({ max_marks: parseNumber(e.target.value) })}
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-effort`} className={cn(labelClass, "lg:sr-only")}>
            Study hours
          </label>
          <input
            id={`${idPrefix}-effort`}
            type="number"
            min={0.5}
            step={0.5}
            className={fieldClass}
            value={numberValue(q.effort_hours)}
            disabled={disabled}
            onChange={(e) => onChange({ effort_hours: parseNumber(e.target.value) })}
          />
        </div>
        {/* Own full-width row below lg, button at the right edge (not floating mid-form on phones). */}
        <div className="col-span-2 flex items-end justify-end sm:col-span-3 lg:col-span-1">
          {onRemove ? (
            <button
              type="button"
              onClick={onRemove}
              disabled={disabled}
              className="inline-grid size-11 shrink-0 place-items-center rounded-control p-2 text-fg-muted hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50 sm:size-8"
              aria-label={`Remove question ${Number.isFinite(q.question) ? q.question : ""}`}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-2 grid gap-2 lg:grid-cols-2">
        <div>
          <label htmlFor={`${idPrefix}-prompt`} className={labelClass}>
            Question text
          </label>
          <textarea
            id={`${idPrefix}-prompt`}
            rows={2}
            className={areaClass}
            value={q.prompt ?? ""}
            maxLength={5000}
            disabled={disabled}
            onChange={(e) => onChange({ prompt: e.target.value })}
            placeholder="Shown to the grader with the student's answer (optional)"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-criteria`} className={labelClass}>
            Criteria{" "}
            <span className="normal-case text-fg-muted">
              (one per line{mcq || q.marking_scheme?.length ? "; optional - generated when blank" : ""})
            </span>
          </label>
          <textarea
            id={`${idPrefix}-criteria`}
            rows={2}
            className={areaClass}
            value={criteriaText}
            disabled={disabled}
            onChange={(e) => onChange({ grading_criteria: e.target.value.split("\n") })}
            placeholder={"Names both alleles (1)\nDraws the Punnett square (1)"}
          />
        </div>
      </div>

      <div className="mt-3 border-t border-border-soft pt-3">
        <div className="max-w-xs">
          <QuestionTypeField idPrefix={idPrefix} question={q} disabled={disabled} onChange={onChange} />
        </div>
        <details className="mt-2 rounded-control border border-border bg-surface px-3">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-heading">
            <Settings2 className="size-4 shrink-0 text-kpi-icon" aria-hidden />Advanced Question Options
          </summary>
          <div className="grid gap-2 pb-3 sm:grid-cols-2">
          <BloomField idPrefix={idPrefix} question={q} disabled={disabled} onChange={onChange} />
          </div>
        </details>
        <div className="mt-2">
          <QuestionMarkingFields idPrefix={idPrefix} question={q} policy={policy} disabled={disabled} onChange={onChange} />
        </div>
      </div>

      <div className="mt-2">
        <button
          type="button"
          onClick={() => setShowAnswer((v) => !v)}
          aria-expanded={showAnswer}
          aria-controls={`${idPrefix}-answer-panel`}
          className="inline-flex min-h-11 flex-wrap items-center gap-1 rounded-tag text-xs font-medium text-fg-muted hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-0"
        >
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showAnswer && "rotate-180")} aria-hidden />
          Expected answer{mcq ? " (optional for MCQs)" : ""}
          {aiDrafted ? (
            <Tag tone="info" className="ml-1.5">
              Draft - teacher review pending
            </Tag>
          ) : null}
          {changeTag ? (
            <Tag tone="warn" className="ml-1.5">
              {changeTag}
            </Tag>
          ) : null}
        </button>
        <div id={`${idPrefix}-answer-panel`} hidden={!showAnswer} className="mt-1.5">
          <label htmlFor={`${idPrefix}-answer`} className="sr-only">
            Expected answer
          </label>
          <textarea
            id={`${idPrefix}-answer`}
            rows={3}
            className={cn(areaClass, aiDrafted && "border-border-strong bg-canvas")}
            value={q.expected_answer}
            maxLength={10000}
            disabled={disabled}
            onChange={(e) => onChange({ expected_answer: e.target.value })}
            placeholder="Model answer the grader compares against"
          />
        </div>
      </div>

      {problems.length > 0 ? (
        <p className="mt-2 text-xs text-danger">Needs: {problems.join(", ")}</p>
      ) : null}
    </li>
  );
}

/**
 * A student's view of one question of the key: the question as read, then its answer. An MCQ's
 * answer is chosen in the table above (a letter, several accepted options or a bonus); several
 * accepted options are ticked here. A written question shows its marks and model answer.
 */
function StudentQuestionRow({
  idPrefix,
  question: q,
  problems,
  disabled,
  onChange,
}: {
  idPrefix: string;
  question: RubricQuestion;
  problems: string[];
  disabled?: boolean;
  onChange: (patch: Partial<RubricQuestion>) => void;
}) {
  const mcq = isMcq(q);
  const several = mcq && mcqKeyMode(q) === "several";
  const accepted = new Set(acceptedLetters(q));
  const letters = (q.options && q.options.length >= 2 ? OPTION_LETTERS.slice(0, q.options.length) : OPTION_LETTERS.slice(0, 4)) as readonly string[];
  return (
    <li className="space-y-3">
      {q.prompt ? <p className="whitespace-pre-line text-sm text-fg">{q.prompt}</p> : null}
      {several ? (
        <fieldset>
          <legend className={labelClass}>Accepted options (any one earns full marks)</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {letters.map((letter) => (
              <label key={letter} className="inline-flex min-h-11 items-center gap-2 text-sm text-fg sm:min-h-0">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={accepted.has(letter)}
                  disabled={disabled}
                  onChange={(e) => {
                    const next = new Set(accepted);
                    if (e.target.checked) next.add(letter);
                    else next.delete(letter);
                    onChange({ accepted_options: letters.filter((l) => next.has(l)) });
                  }}
                />
                {letter}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {mcq ? null : (
        <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
          <div>
            <label htmlFor={`${idPrefix}-marks`} className={labelClass}>
              Marks
            </label>
            <input
              id={`${idPrefix}-marks`}
              type="number"
              min={0.5}
              step={0.5}
              className={fieldClass}
              value={numberValue(q.max_marks)}
              disabled={disabled}
              onChange={(e) => onChange({ max_marks: parseNumber(e.target.value) })}
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-answer`} className={labelClass}>
              Model answer
            </label>
            <textarea
              id={`${idPrefix}-answer`}
              rows={3}
              className={areaClass}
              value={q.expected_answer}
              maxLength={10000}
              disabled={disabled}
              onChange={(e) => onChange({ expected_answer: e.target.value })}
            />
          </div>
        </div>
      )}
      {mcq && !several && !q.prompt ? (
        <p className="text-sm text-fg-muted">Choose the answer in the table above.</p>
      ) : null}
      {problems.length > 0 ? <p className="text-xs text-danger">Needs: {problems.join(", ")}</p> : null}
    </li>
  );
}
