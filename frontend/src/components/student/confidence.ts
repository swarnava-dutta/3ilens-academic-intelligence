// "Confidence in assessment" (journey S37, decision D13): how much evidence stands behind the student's
// results - High, Moderate or Limited, with the reasons. It is never a readiness score, a rank or a
// chance of qualifying, and it says nothing about whether the marks are right.
import type { HistoryEntry, Result } from "@/lib/types";
import { isPartialCounts } from "@/lib/attempt-scope";
import { hardToReadCount } from "@/components/report/format";
import { daysBetween, fmtDate, FULL_PAPER_QUESTIONS, isFullPaper, istDay, papersOnly } from "./format";

export type ConfidenceLevel = "High" | "Moderate" | "Limited";

export interface Confidence {
  level: ConfidenceLevel;
  /** Compact explanation for the summary KPI. */
  short: string;
  /** What holds it back (each one lowers the level). */
  limits: string[];
  /** What supports it. */
  supports: string[];
  /** The one step that would add the most evidence. */
  next: string;
}

/** A latest test older than this is "last assessed on ..." rather than current. */
export const RECENT_DAYS = 30;

/**
 * The level from the graded papers (oldest first) and the report of the paper the page stands on
 * (`basisReport`, the latest full paper). No limit is High, one is Moderate, two or more are Limited.
 * Null when nothing is graded yet: there is no evidence to judge, so no level is shown. Undefined while
 * that report loads: its release and reading checks decide the level, so none is shown before them.
 */
export function assessConfidence(
  history: HistoryEntry[],
  basisReport: Result | null | undefined,
  today: string,
): Confidence | null | undefined {
  const all = papersOnly(history);
  const papers = all.filter((h) => !h.outcome_counts || !isPartialCounts(h.outcome_counts));
  const last = papers.at(-1) ?? all.at(-1);
  if (!last) return null;
  const full = papers.filter(isFullPaper);
  const basis = full.at(-1) ?? last;
  if (basisReport === undefined || (basisReport && basisReport.submission.id !== basis.submission_id)) return undefined;
  const limits: string[] = [];
  const compactLimits: string[] = [];
  const addLimit = (reason: string, short: string) => {
    limits.push(reason);
    compactLimits.push(short);
  };
  const supports: string[] = [];
  const partial = all.filter((h) => h.outcome_counts && isPartialCounts(h.outcome_counts)).length;
  if (partial) addLimit(`${partial} incomplete ${partial === 1 ? "attempt is" : "attempts are"} kept separate from full tests.`, `${partial} partial ${partial === 1 ? "attempt" : "attempts"} set aside`);

  if (full.length >= 2) supports.push(`${full.length} full-length tests graded.`);
  else if (full.length === 1) addLimit("Only one full-length test so far.", "Only one full-length test");
  else addLimit(`No full-length test yet: the tests so far had fewer than ${FULL_PAPER_QUESTIONS} questions or left out a subject.`, "No full-length test yet");
  if (papers.length > full.length) {
    const short = papers.length - full.length;
    supports.push(`${short} shorter ${short === 1 ? "test adds" : "tests add"} evidence on single chapters.`);
  }

  const age = daysBetween(istDay(last.date), today);
  if (age > RECENT_DAYS) addLimit(`Last assessed on ${fmtDate(last.date)}.`, "Latest test over a month old");
  else supports.push(`Last test on ${fmtDate(last.date)}.`);

  if (!basisReport) {
    addLimit("Your latest report could not be loaded, so whether it is checked and released is not known.", "Latest report unavailable");
  } else {
    const answered = basisReport.question_evaluations.filter((q) => q.result_kind !== "bonus" && q.result_kind !== "blank"
      && (q.student_answer.trim() || q.selected_option)).length;
    if (answered < 30 || isPartialCounts(basisReport.outcome_counts)) addLimit(`Only ${answered} answers given on the assessment behind this view.`, `Only ${answered} answers given`);
    else if (answered < 90) addLimit(`${answered} answers given, part of a paper.`, `${answered} answers given`);
    else supports.push(`${answered} answers given on the assessment behind this view.`);
    const hints = basisReport.topic_mastery.filter((t) => t.questions.length < 3).length;
    if (hints) addLimit(`${hints} chapters rest on fewer than 3 questions.`, "Few questions per chapter");
    const unclear = hardToReadCount(basisReport);
    if (basisReport.extraction?.corrected_by_faculty && unclear === 0) supports.push("The answers were checked against the source pages.");
    else if (unclear > 0) addLimit(`${unclear} ${unclear === 1 ? "answer was" : "answers were"} hard to read and not yet checked.`, `${unclear} unclear ${unclear === 1 ? "answer" : "answers"} to check`);
    if (basisReport.rubric.source === "saved_test") supports.push("Marked against a verified bank key (the past papers' printed answers).");
    if (basisReport.release?.status === "RELEASED") supports.push("Your teacher released the result.");
    else if (basisReport.submission.origin !== "student") addLimit("Provisional: your teacher has not released the result yet.", "Teacher release pending");
  }

  const thin = !!basisReport && (isPartialCounts(basisReport.outcome_counts) || basisReport.question_evaluations.filter(
    (q) => q.result_kind !== "bonus" && q.result_kind !== "blank" && (q.student_answer.trim() || q.selected_option),
  ).length < 30);
  const level: ConfidenceLevel = thin ? "Limited" : limits.length === 0 ? "High" : limits.length === 1 ? "Moderate" : "Limited";
  const next =
    full.length === 0
      ? "Take a full-length test to add evidence."
      : full.length === 1
        ? "Take another full-length test to add evidence."
        : age > RECENT_DAYS
          ? "Take a new test: your latest evidence is over a month old."
          : "Keep testing every week or two.";
  return { level, short: compactLimits[0] ?? `${full.length} full-length tests graded`, limits, supports, next };
}
