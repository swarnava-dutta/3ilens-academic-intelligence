"use client";

import { ChevronDown, Circle, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { PlanAction } from "@/lib/actions-api";
import type { FocusTopicRow, QuestionEvaluation, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtMarks, fmtNumber, fmtPct1, fmtPctValue, slug } from "../format";
import { FOLD, currentHash, focusQuestion, openFoldAndScroll } from "../report-events";
import { matchPending, usePlanActions } from "../pending-actions";
import { focusRowAction, PlanActionButtons, studyText } from "../plan-action-buttons";
import { TeacherOnly, useReportView } from "../report-view-mode";
import { scrollMargin } from "../section-nav";
import { focusRing, linkButton, numeric } from "./tokens";

const CHIPS_SHOWN = 6;
/** Priorities shown before "Show all": the first few carry most of the marks. */
const ROWS_SHOWN = 3;

/** Dispatched (detail: the row's anchor id) before a link scrolls to a priority row that may be folded away. */
export const SHOW_FOCUS_EVENT = "sair:show-focus";

/** Fill class of a subject's series colour (the colour follows the subject, never its rank). */
export function subjectFill(subject: string | null | undefined): string {
  const s = (subject ?? "").toLowerCase();
  if (s.includes("phys")) return "bg-series-1";
  if (s.includes("chem")) return "bg-series-2";
  if (s.includes("zoo")) return "bg-series-4";
  if (s.includes("bot") || s.includes("bio")) return "bg-series-3";
  return "bg-series-context";
}

/** The subject's series colour as a CSS value, for borders and dots (same rule as `subjectFill`). */
export function subjectColor(subject: string | null | undefined): string {
  const s = (subject ?? "").toLowerCase();
  if (s.includes("phys")) return "var(--color-series-1)";
  if (s.includes("chem")) return "var(--color-series-2)";
  if (s.includes("zoo")) return "var(--color-series-4)";
  if (s.includes("bot") || s.includes("bio")) return "var(--color-series-3)";
  return "var(--color-series-context)";
}

/** "Q4" chip: wrong (red tint, X glyph) or blank (white, hollow circle); opens the question's card. */
function RefChip({ n, kind }: { n: number; kind: QuestionEvaluation["result_kind"] | undefined }) {
  const wrong = kind === "wrong" || kind === "zero" || kind === "partial";
  return (
    <button
      type="button"
      onClick={() => focusQuestion(n)}
      title={`Q${n}: ${wrong ? "wrong" : "blank"}, open the question`}
      className={cn(
        "inline-flex h-11 min-w-11 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-tag border px-1.5 text-xs font-medium transition-colors duration-150 sm:h-7 sm:min-w-0",
        numeric,
        focusRing,
        wrong
          ? "border-bad-600/30 bg-bad-50 text-bad-700 hover:border-bad-600"
          : "border-line-strong bg-surface text-fg hover:bg-sunken",
      )}
    >
      {wrong ? <X className="size-3 shrink-0" strokeWidth={2} aria-hidden /> : <Circle className="size-2.5 shrink-0" strokeWidth={2} aria-hidden />}Q{n}
      <span className="sr-only">{wrong ? " wrong" : " blank"}</span>
    </button>
  );
}

/** One labelled group of question chips ("Skipped", "Wrong"), the first few, then "+N more". */
function RefRow({
  label,
  refs,
  kinds,
}: {
  label: string;
  refs: number[];
  kinds: Map<number, QuestionEvaluation>;
}) {
  const [all, setAll] = useState(false);
  if (!refs.length) return null;
  const shown = all ? refs : refs.slice(0, CHIPS_SHOWN);
  const more = refs.length - shown.length;
  return (
    <div role="group" aria-label={`${label}: ${refs.length}`} className="flex flex-wrap items-center gap-2">
      <span className="mr-0.5 text-xs font-semibold text-fg-muted">{label}</span>
      {shown.map((n) => (
        <RefChip key={n} n={n} kind={kinds.get(n)?.result_kind} />
      ))}
      {more > 0 ? (
        <button type="button" onClick={() => setAll(true)} className={cn(linkButton, "px-1 text-xs sm:h-7")}>
          +{more} more
        </button>
      ) : null}
    </div>
  );
}

/** What a row's buttons act for: the report's student and submission (none on an archived version). */
type ActionTarget = {
  studentKey: string;
  submissionId: number;
  chapterLevel: boolean;
  plan: Result["study_plan"];
  /** The student's pending actions, so a row already kept shows its date instead of a second "later". */
  pending: PlanAction[] | undefined;
} | null;

function FocusRow({
  row,
  rank,
  kinds,
  target,
  maxGain,
  actionFor,
  chapterLevel,
  folded = false,
}: {
  row: FocusTopicRow;
  rank: number;
  kinds: Map<number, QuestionEvaluation>;
  target: number;
  maxGain: number;
  actionFor: ActionTarget;
  chapterLevel: boolean;
  /** Past the first few rows and "Show all" not chosen: hidden on screen, still printed. */
  folded?: boolean;
}) {
  const { area, teacher } = useReportView();
  const kindOf = (n: number) => kinds.get(n)?.result_kind;
  // The server sends both lists; an older payload only has question_refs.
  const blank = row.blank_refs ?? row.question_refs.filter((n) => kindOf(n) === "blank");
  const wrong = row.wrong_refs ?? row.question_refs.filter((n) => kindOf(n) !== "blank");
  // The chips follow the advice: a topic to learn starts from what was skipped.
  const lists: [string, number[]][] =
    row.action === "learn"
      ? [
          ["Skipped", blank],
          ["Wrong", wrong],
        ]
      : [
          ["Wrong", wrong],
          ["Skipped", blank],
        ];
  const share = maxGain > 0 ? Math.max(2, (row.gain / maxGain) * 100) : 0;
  const subject = row.subject && row.subject !== row.topic ? row.subject : null;
  return (
    <li
      id={`focus-${slug(row.topic)}`}
      className={cn(
        "grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 py-3 first:pt-0 last:pb-0 print:break-inside-avoid",
        folded && "hidden print:grid",
        scrollMargin,
      )}
    >
      <span
        className={cn("mt-px grid size-6 place-items-center rounded-full bg-lime/70 text-xs font-bold text-ok-600 [print-color-adjust:exact]", numeric)}
        aria-hidden
      >
        {rank}
      </span>
      <div className="min-w-0">
        <div className="space-y-1.5">
          <div className="min-w-0 flex-1">
            <h3 className="max-w-[42ch] text-balance text-sm font-bold text-heading">
              <span className="sr-only">{rank}. </span>
              {row.topic}
            </h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-fg-muted">
              {subject ? (
                <>
                  <span aria-hidden className="size-2 shrink-0 rounded-full [print-color-adjust:exact]" style={{ background: subjectColor(row.subject) }} />
                  <span>{subject}</span>
                  <span aria-hidden>·</span>
                </>
              ) : null}
              <span>
                now{" "}
                <span className={cn(numeric, "whitespace-nowrap font-semibold text-fg")}>
                  {fmtMarks(row.score)}/{fmtMarks(row.max_marks)}
                </span>{" "}
                <span className="whitespace-nowrap tabular-nums">({fmtPct1(row.score, row.max_marks)})</span>
              </span>
              {row.low_evidence ? (
                <>
                  <span aria-hidden>·</span>
                  <span>based on {row.n} {row.n === 1 ? "question" : "questions"}</span>
                </>
              ) : null}
            </p>
          </div>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-xs text-fg-muted">
                <span className={cn("whitespace-nowrap text-lg font-extrabold tracking-[-0.02em] text-ok-600", numeric)}>+{fmtMarks(row.gain)}</span>
                <span className="whitespace-nowrap tabular-nums">marks to {fmtNumber(target)}%</span>
              </p>
              {actionFor && area !== "student" && teacher ? (
                <RowActions row={row} rank={rank} actionFor={actionFor} audience="staff" compact />
              ) : null}
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-[3px] bg-line-soft" aria-hidden>
              <div className={cn("h-full rounded-[3px] [print-color-adjust:exact]", subjectFill(row.subject))} style={{ width: `${share}%` }} />
            </div>
          </div>
        </div>
        <p className="mt-2 text-dense text-fg">{studyText(row.what_to_study, chapterLevel)}</p>
        {blank.length || wrong.length ? (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 print:hidden">
            {lists.map(([label, refs]) => (
              <RefRow key={label} label={label} refs={refs} kinds={kinds} />
            ))}
          </div>
        ) : null}
        {actionFor && area === "student" ? (
          <RowActions row={row} rank={rank} actionFor={actionFor} audience="student" />
        ) : null}
      </div>
    </li>
  );
}

/** Do it now / Do it later (or, once kept, its date with Do it now, Mark done and Change date). */
function RowActions({
  row,
  rank,
  actionFor,
  audience,
  compact = false,
}: {
  row: FocusTopicRow;
  rank: number;
  actionFor: NonNullable<ActionTarget>;
  audience: "student" | "staff";
  compact?: boolean;
}) {
  const draft = focusRowAction(row, actionFor.chapterLevel, actionFor.submissionId, rank, actionFor.plan);
  const kept = matchPending(actionFor.pending, draft);
  return (
    <PlanActionButtons
      key={kept?.id ?? "new"}
      studentKey={actionFor.studentKey}
      action={kept ? { ...kept, ...draft, reason: kept.reason } : draft}
      compact={compact}
      audience={audience}
      className={cn("min-w-0 max-w-full print:hidden", !compact && "mt-3")}
    />
  );
}

/** "Physics and Chemistry to 70% add +116: 518/720 (71.9%), past the On track line (504)." */
export function routeLine(result: Result): string | null {
  const focus = result.focus_topics;
  const band = result.score_band;
  const rows = focus?.rows ?? [];
  const target = focus?.target_pct ?? 85;
  if (!band || band.marks_to_target <= 0 || Math.abs(band.target_pct - target) > 1e-9 || !rows.length) return null;
  const picked: FocusTopicRow[] = [];
  let sum = 0;
  for (const r of rows) {
    picked.push(r);
    sum += r.gain;
    if (sum >= band.marks_to_target - 1e-9) break;
  }
  if (sum < band.marks_to_target - 1e-9) return null;
  const names = picked.map((r) => r.topic);
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const line = band.target_source === "batch_target" ? "your target" : "the On track line";
  const end = result.total_score + sum;
  return (
    `${who} to ${fmtNumber(target)}% ${names.length === 1 ? "adds" : "add"} +${fmtMarks(sum)}: ` +
    `${fmtMarks(end)}/${fmtMarks(result.total_marks)} (${fmtPct1(end, result.total_marks)}), past ${line} (${fmtMarks(band.target_marks)}).`
  );
}

/**
 * "Priority for final exam preparation": the server's chapters (or subjects, when no chapters were read) below the
 * target, ranked by the marks reaching it adds. Each row has a rank circle, the chapter with its subject
 * and score now, the marks it adds (with a bar in its subject's colour), what to study, and its
 * questions in two labelled groups (skipped / wrong, in the order of the advice). The first few rows
 * show; "Show all" opens the rest (all print). With `keepWarm`, areas already at the target get one
 * "keep warm" line (the report page shows them under Strengths instead).
 */
export function FocusList({ result, actions = true, keepWarm = true }: { result: Result; actions?: boolean; keepWarm?: boolean }) {
  const { preview } = useReportView();
  const focus = result.focus_topics;
  const planned = usePlanActions(result.submission.student_ref, false);
  const actionFor: ActionTarget = actions
    ? {
        studentKey: result.submission.student_ref,
        submissionId: result.submission.id,
        chapterLevel: focus?.level === "chapter",
        plan: result.study_plan,
        pending: planned.data?.pending,
      }
    : null;
  const kinds = new Map(result.question_evaluations.map((q) => [q.question, q]));
  const rows = focus?.rows ?? [];
  const target = focus?.target_pct ?? 85;
  const warm = focus?.keep_warm ?? [];
  const maxGain = Math.max(0, ...rows.map((r) => r.gain));
  const anchors = rows.map((r) => `focus-${slug(r.topic)}`);
  // A deep link to a folded row (#focus-optics) opens the full list.
  const [all, setAll] = useState(() => anchors.indexOf(currentHash()) >= ROWS_SHOWN);
  const folded = rows.length - ROWS_SHOWN;

  useEffect(() => {
    const onShow = (e: Event) => {
      if (anchors.indexOf((e as CustomEvent<string>).detail) >= ROWS_SHOWN) setAll(true);
    };
    window.addEventListener(SHOW_FOCUS_EVENT, onShow);
    return () => window.removeEventListener(SHOW_FOCUS_EVENT, onShow);
  });

  return (
    <div className="space-y-3">
      {focus?.level === "subject" ? (
        <TeacherOnly>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-dense text-fg-muted">
            Chapter breakdown is not available for this paper yet.
            <button type="button" onClick={() => openFoldAndScroll(FOLD.review)} className={linkButton}>
              Re-grade to read chapters from the printed paper
            </button>
          </p>
        </TeacherOnly>
      ) : null}
      {preview && actionFor && rows.length ? (
        <p className="text-dense text-fg-muted print:hidden">
          The student sees Do it now and Do it later on each row here.
        </p>
      ) : null}
      {rows.length ? (
        <ol className="divide-y divide-line-soft">
          {rows.map((r, i) => (
            <FocusRow
              key={r.topic}
              row={r}
              rank={i + 1}
              kinds={kinds}
              target={target}
              maxGain={maxGain}
              actionFor={actionFor}
              chapterLevel={focus?.level === "chapter"}
              folded={!all && i >= ROWS_SHOWN}
            />
          ))}
        </ol>
      ) : (
        <p className="text-sm text-fg">
          Every {focus?.level === "chapter" ? "chapter" : "subject"} is at {fmtNumber(target)}% or above. Keep it there with
          mixed timed practice.
        </p>
      )}
      {folded > 0 ? (
        <p className="flex flex-wrap items-center gap-x-2 border-t border-line-soft pt-2 text-xs text-fg-muted print:hidden">
          <span>
            Top {all ? rows.length : ROWS_SHOWN} of {rows.length} {focus?.level === "chapter" ? "chapters" : "areas"}
          </span>
          <span aria-hidden>·</span>
          <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(linkButton, "text-xs")}>
            {all ? "Show fewer" : `Show all ${rows.length}`}
            <ChevronDown className={cn("size-3.5 transition-transform duration-150", all && "rotate-180")} strokeWidth={1.75} aria-hidden />
          </button>
        </p>
      ) : null}
      {keepWarm && rows.length && warm.length ? (
        <div className="border-t border-line-soft pt-3">
          <h3 className="text-sm font-semibold text-heading">
            Keep warm: already at {fmtNumber(target)}% or above
          </h3>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-dense text-fg">
            {warm.map((w) => (
              <li key={w.topic}>
                {w.topic} <span className={cn(numeric, "text-fg-muted")}>{fmtPctValue(w.mastery)}</span>
              </li>
            ))}
            {focus?.keep_warm_more ? <li className="text-fg-muted">and {focus.keep_warm_more} more</li> : null}
          </ul>
          <p className="mt-1 text-xs text-fg-muted">A short mixed set each week keeps them there.</p>
        </div>
      ) : null}
    </div>
  );
}
