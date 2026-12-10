// Formatting and status rules for the student area (one place, so the dashboard, tests, reports,
// plan and progress pages agree).
import { MINUS } from "@/lib/format";
import type { AssignedTest, HistoryEntry, Submission } from "@/lib/types";
import { isPartialCounts } from "@/lib/attempt-scope";

const IST = "Asia/Kolkata";

export const LABELS = {
  readiness: "Your readiness",
  resultsSummary: "Results summary",
  paperSummary: "This paper",
  score: "Score",
  assessments: "Assessments",
  results: "My Results",
  upload: "Add answer sheet",
  intake: "Intake & review",
  newTest: "New practice test",
  startTest: "Start test",
  plan: "Study Plan",
  pending: "Pending actions",
  trend: "Performance Trend",
  exam: "Exam & syllabus",
  topics: "Chapter performance",
  /** The ranked P1-P5 chapter list (Up next, Study Plan, report); the quadrant chart is the matrix. */
  priorities: "Exam priorities",
  matrix: "Priority matrix",
  errors: "Error intelligence",
  studyTime: "Weekly study time",
} as const;

/** "27 Nov 2026" in India Standard Time; a bare YYYY-MM-DD is that calendar day. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00+05:30` : iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short", year: "numeric" }).format(d).replace(/ /g, "\u00a0");
}

/** YYYY-MM-DD of an instant in IST (bare dates pass through). */
export function istDay(iso: string | Date): string {
  if (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Whole days from one YYYY-MM-DD to another (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Marks without trailing zeros, negatives with a real minus sign: 399, 12.5, −4. */
export function marks(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "";
  return String(Number(n.toFixed(2))).replace(/^-/, MINUS);
}

/** Signed change in marks: +12, −8, 0. */
export function signedMarks(n: number): string {
  const v = Number(n.toFixed(2));
  return v > 0 ? `+${v}` : v < 0 ? `${MINUS}${Math.abs(v)}` : "0";
}

/** Whole percentage: 55.4 -> "55%". */
export function pct(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? `${Math.round(value)}%` : "";
}

// ---------------------------------------------------------------- sheet status
/** The six processing states a student sees (journey S31). */
export type SheetStage = "received" | "validating" | "needs_input" | "scoring" | "ready" | "failed";

export const STAGE_LABEL: Record<SheetStage, string> = {
  received: "Received",
  validating: "Validating",
  needs_input: "Needs input",
  scoring: "Scoring",
  ready: "Report ready",
  failed: "Failed",
};

const SCORING_STEP = /evaluat|grad|rubric|scor|marking|insight|roi|priorit|mastery|persist|sav|stor/i;
const VALIDATING_STEP = /pre.?process|deskew|render|ocr|vision|extract|transcri|structur|paper|match|valid|read/i;

export function sheetStage(sub: Pick<Submission, "status" | "current_step">): SheetStage {
  switch (sub.status) {
    case "PENDING":
      return "received";
    case "PROCESSING":
      return SCORING_STEP.test(sub.current_step ?? "") ? "scoring"
        : VALIDATING_STEP.test(sub.current_step ?? "") ? "validating" : "received";
    case "HUMAN_REVIEW_REQUIRED":
      return "needs_input";
    case "COMPLETED":
      return "ready";
    default:
      return "failed";
  }
}

/** Still moving through the pipeline (the page polls while any sheet is). */
export function inFlight(sub: Pick<Submission, "status">): boolean {
  return sub.status === "PENDING" || sub.status === "PROCESSING";
}

/** A result the student cannot see yet. The server sets `withheld` from each test's release policy. */
export function awaitingRelease(sub: Pick<Submission, "withheld">): boolean {
  return Boolean(sub.withheld);
}

/** What happens next for a sheet, in one plain sentence. */
export function stageNote(sub: Submission): string {
  if (awaitingRelease(sub)) {
    return "Marked. Your teacher releases the result after checking.";
  }
  switch (sheetStage(sub)) {
    case "received":
      return "Waiting its turn to be read.";
    case "validating":
      return "Reading the pages and checking they match the paper and its key.";
    case "scoring":
      return "Marking each answer against the key.";
    case "needs_input":
      return needsInputNote(sub);
    case "ready":
      return sub.origin === "student" ? "Your own practice: marks are shown at once." : "Released by your teacher.";
    case "failed":
      return "This sheet could not be graded. Upload it again with clearer pages, or ask your teacher.";
  }
}

/** Why a held sheet waits and what happens next (the question paper is needed whoever uploaded the sheet). */
export function needsInputNote(sub: Pick<Submission, "review_reason" | "origin">): string {
  const next = sub.review_reason === "questions_missing"
    ? "Upload the question paper so the report can show strong and weak chapters."
    : sub.origin === "student" ? "Check the answers yourself or upload it again." : "Your teacher checks it against your pages; nothing is needed from you.";
  return `${reviewReasonText(sub.review_reason)} ${next}`;
}

export function reviewReasonText(reason: Submission["review_reason"]): string {
  switch (reason) {
    case "questions_missing": return "No questions were found in the answer key or on the answer sheet.";
    case "paper_mismatch": return "This sheet does not seem to match the paper or key it was uploaded with.";
    case "paper_reordered": return "The questions are in a different order from the key (another set or code).";
    case "no_answers": return "No answers could be found on the pages.";
    case "mostly_blank": return "Fewer than half the questions have an answer.";
    default: return "Some pages were hard to read.";
  }
}

// ---------------------------------------------------------------- test names
/** A test's display name: the paper's name without the version suffix the key carries. */
export function testName(name: string | null | undefined): string {
  const text = (name ?? "").replace(/\s+/g, " ").trim().replace(/\s+v\d+(?:\.\d+)*$/i, "").replace(/(\w)-(?=\w)/g, "$1‑");
  return text || "Untitled test";
}

/** An online test's name with its "(test N)", as its key and My Results name it, so two "Mock test"s differ. */
export function testTitle(title: string, id: number): string {
  return title.includes(`(test ${id})`) ? testName(title) : `${testName(title)} (test ${id})`;
}

/** Key id -> the paper's name, from the test list and the graded history (never the key's version code). */
export function paperNames(tests: { rubric_id: number; name: string }[], history: HistoryEntry[]): Map<number, string> {
  const names = new Map(tests.map((t) => [t.rubric_id, testName(t.name)]));
  for (const h of history) if (h.rubric_id != null) names.set(h.rubric_id, testName(h.rubric_name));
  return names;
}

/** The paper a sheet was graded against: the history entry's name, else the uploaded file's name. */
export function sheetName(sub: Submission, history: HistoryEntry[]): string {
  const h = history.find((e) => e.submission_id === sub.id);
  if (h) return testName(h.rubric_name);
  const online = /^Online test \d+ - /.test(sub.original_filename) ? "Online test" : null;
  return online ?? sub.original_filename ?? "Uploaded sheet";
}

/** Papers only (voice answers are oral checks, listed apart). */
export function papersOnly(history: HistoryEntry[]): HistoryEntry[] {
  return history.filter((h) => (h.input_kind ?? "document") !== "voice");
}

/**
 * Same paper shape, so a change in marks means something: the same maximum marks and subjects, and
 * either the same test, two full papers, or two short tests on the same chapters (a Current
 * Electricity drill is not compared with a Dual Nature drill). Incomplete attempts never compare.
 */
export function comparable(a: HistoryEntry, b: HistoryEntry): boolean {
  if (a.submission_id === b.submission_id) return true;
  const subjects = (h: HistoryEntry) => [...h.subjects].map((s) => s.toLowerCase()).sort().join("|");
  if (a.total_marks !== b.total_marks || subjects(a) !== subjects(b)) return false;
  if ([a, b].some((h) => h.outcome_counts && isPartialCounts(h.outcome_counts))) return false;
  if (a.rubric_id != null && a.rubric_id === b.rubric_id) return true;
  const long = (h: HistoryEntry) => (h.outcome_counts?.total_questions ?? 0) >= FULL_PAPER_QUESTIONS;
  if (long(a) && long(b)) return true;
  const scope = (h: HistoryEntry) => [...(h.chapters ?? [])].map((c) => c.toLowerCase()).sort().join("|");
  // Older API builds send no chapters: keep the shape rule rather than hide every trend.
  if (a.chapters === undefined || b.chapters === undefined) return true;
  return scope(a) !== "" && scope(a) === scope(b);
}

/** A full paper has at least this many questions (a NEET section is 45). */
export const FULL_PAPER_QUESTIONS = 45;

/** NEET subjects a paper covers (Botany and Zoology count as Biology). */
export function subjectsCovered(subjects: string[]): number {
  const s = subjects.map((x) => x.toLowerCase());
  return [/^phys/, /^chem/, /^(bio|bot|zoo)/].filter((re) => s.some((x) => re.test(x))).length;
}

/** A whole-syllabus paper: enough questions across Physics, Chemistry and Biology. */
export function isFullPaper(h: HistoryEntry): boolean {
  return !!h.outcome_counts && !isPartialCounts(h.outcome_counts)
    && h.outcome_counts.total_questions >= FULL_PAPER_QUESTIONS && subjectsCovered(h.subjects) === 3;
}

/**
 * The paper the dashboard, plan and progress stand on (oldest-first input): the latest full paper,
 * so a 10-question drill does not replace the whole-syllabus picture; the latest test of any size when
 * there is no full paper. With it, the latest earlier paper of the same length and subjects.
 */
export function latestPair(history: HistoryEntry[]): { latest: HistoryEntry | null; previous: HistoryEntry | null } {
  const papers = papersOnly(history).filter((h) => !h.outcome_counts || !isPartialCounts(h.outcome_counts));
  const full = papers.filter(isFullPaper);
  const pool = full.length ? full : papers;
  const latest = pool.at(-1) ?? null;
  if (!latest) return { latest: null, previous: null };
  const previous = [...pool.slice(0, -1)].reverse().find((h) => comparable(h, latest)) ?? null;
  return { latest, previous };
}

/** Today in IST as YYYY-MM-DD (pass the function itself to useState). */
export function todayIst(): string {
  return istDay(new Date());
}

/** Due-date bucket of a pending item (journey S44): neutral words, never a warning colour. */
export type DueBucket = "overdue" | "today" | "upcoming" | "undated";

export function dueBucket(due: string | null | undefined, today: string): DueBucket {
  if (!due) return "undated";
  if (due < today) return "overdue";
  return due === today ? "today" : "upcoming";
}

/** "Due today", "Due 12 Dec 2026", "Was due 2 Dec 2026", "No date". */
export function dueText(due: string | null | undefined, today: string): string {
  switch (dueBucket(due, today)) {
    case "undated":
      return "No date";
    case "overdue":
      return `Was due ${fmtDate(due)}`;
    case "today":
      return "Due today";
    default:
      return `Due ${fmtDate(due)}`;
  }
}

// ---------------------------------------------------------------- assigned tests
/** Where an assigned test stands for the student (older API builds send no `access`). */
export function accessOf(row: AssignedTest) {
  return row.access ?? (row.delivery_mode === "offline" ? "offline" : row.attempt ? "submitted" : "open");
}

/** Can still be started or resumed online. */
export function isOpen(row: AssignedTest): boolean {
  return ["open", "in_progress"].includes(accessOf(row));
}
