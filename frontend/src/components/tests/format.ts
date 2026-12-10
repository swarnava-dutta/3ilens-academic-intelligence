import type { AssignmentOut, DeliveryMode, MockDifficulty, MockPattern, MockQuestion, MockSectionKey, ResultVisibility, TestKind, TestObjective, TestStatus } from "@/lib/types";
import { MINUS } from "@/lib/format";
import { recipientsLabel } from "@/lib/recipients";

type AssignmentAudience = Pick<AssignmentOut, "target" | "batch_name" | "student_emails">;

export function assignmentTargetLabel(a: AssignmentAudience): string {
  return a.target === "students" ? `Students: ${recipientsLabel(a.student_emails ?? [])}` : a.batch_name ?? "Batch";
}

export function assignmentTargetTitle(a: AssignmentAudience): string {
  return a.target === "students" ? `Students: ${(a.student_emails ?? []).join(", ")}` : a.batch_name ?? "Batch";
}

/** correct / wrong / blank as the server scores them; bonus: dropped from the paper, +4 to everyone. */
export type Grade = "correct" | "wrong" | "blank" | "bonus";

export const MARKS: Record<Grade, number> = { correct: 4, wrong: -1, blank: 0, bonus: 4 };

export const letter = (i: number) => String.fromCharCode(65 + i);

/** Four option slots (A-D); an option whose text was not transcribed is "". */
export function optionSlots(q: MockQuestion): string[] {
  return Array.from({ length: Math.max(4, q.options.length) }, (_, i) => q.options[i] ?? "");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Seconds as h:mm:ss (never negative). */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** Seconds as "2 h 41 min", "41 min" or "less than a minute". */
export function duration(seconds: number): string {
  const m = Math.round(Math.max(0, seconds) / 60);
  if (m < 1) return "less than a minute";
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
}

/** Minutes as "3 h 20 min" or "45 min". */
export function minutes(min: number): string {
  return duration(min * 60);
}

/** "2026-12-15" or an ISO timestamp -> "15 Dec 2026". A bare date is read as a local date. */
export function fmtDate(iso: string): string {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** A local ISO date, optionally a number of calendar days after today. */
export function todayIso(daysAhead = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Whole days from today to an ISO date (negative: past). */
export function daysUntil(iso: string): number {
  const due = new Date(`${iso}T00:00:00`).getTime();
  const today = new Date(`${todayIso()}T00:00:00`).getTime();
  return Math.round((due - today) / 86_400_000);
}

/** "Due today", "Due tomorrow", "Due in 3 days" (under a week), else "Due 15 Dec 2026"; past: "Was due ...". */
export function dueText(iso: string): string {
  const days = daysUntil(iso);
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days > 1 && days < 7) return `Due in ${days} days`;
  return days < 0 ? `Was due ${fmtDate(iso)}` : `Due ${fmtDate(iso)}`;
}

/** Section names in first-appearance order with their question indices. */
export function sectionsOf(questions: MockQuestion[]): [string, number[]][] {
  const map = new Map<string, number[]>();
  questions.forEach((q, i) => map.set(q.section, [...(map.get(q.section) ?? []), i]));
  return [...map];
}

/**
 * The server's rule (practice_tests.grade): one chosen letter that is any accepted alternative is
 * correct; two or more letters are wrong; an empty key is a dropped (bonus) question, +4 to everyone.
 */
export function grade(chosen: string[], key: string[]): Grade {
  if (!key.length) return "bonus";
  if (!chosen.length) return "blank";
  return chosen.length === 1 && key.includes(chosen[0]) ? "correct" : "wrong";
}

export const KIND_LABEL = { mock: "Full mock", practice: "Practice" } as const;

export const OBJECTIVE_LABEL: Record<TestObjective, string> = {
  baseline: "Baseline",
  full_mock: "Full mock",
  unit_test: "Unit test",
  topic_diagnostic: "Topic diagnostic",
  reassessment: "Reassessment",
  practice: "Practice",
};

export const STATUS_LABEL: Record<TestStatus, string> = { draft: "Draft", approved: "Approved" };
export const DELIVERY_LABEL: Record<DeliveryMode, string> = { online: "Online in 3iLens", offline: "On paper in class" };
export const DELIVERY_SHORT_LABEL: Record<DeliveryMode, string> = { online: "online", offline: "on paper" };
export const RESULT_VISIBILITY_LABEL: Record<ResultVisibility, string> = {
  after_release: "Faculty approval",
  immediate: "Immediate on submit",
};

export function objectiveOf(test: { kind: TestKind; objective?: TestObjective | null }): TestObjective {
  return test.objective ?? (test.kind === "mock" ? "full_mock" : "practice");
}

/** A score with a real minus sign when it is negative. */
export function signed(n: number): string {
  return n < 0 ? `${MINUS}${Math.abs(n)}` : String(n);
}

/** The exam patterns a full mock can follow (question_bank.PATTERNS, practice_tests.MOCK_MINUTES). */
export const PATTERNS: { value: MockPattern; label: string; perSection: number; minutes: number; papers: string }[] = [
  { value: "neet", label: "NEET (current)", perSection: 45, minutes: 180, papers: "NEET 2013 to 2020 and 2025 onward" },
  {
    value: "neet-200",
    label: "NEET 2021-24 / AIPMT prelims",
    perSection: 50,
    minutes: 200,
    papers: "NEET 2021 to 2024 with section B, and AIPMT prelims",
  },
  { value: "aipmt-mains", label: "AIPMT mains", perSection: 30, minutes: 120, papers: "AIPMT mains" },
];

export const SUBJECTS: { value: MockSectionKey; label: string }[] = [
  { value: "Physics", label: "Physics" },
  { value: "Chemistry", label: "Chemistry" },
  { value: "Biology", label: "Biology (Botany and Zoology)" },
  { value: "Botany", label: "Botany" },
  { value: "Zoology", label: "Zoology" },
];

export const DIFFICULTIES: MockDifficulty[] = ["easy", "medium", "hard"];

/** Practice tests: 90 seconds a question (practice_tests.PRACTICE_SECONDS_PER_QUESTION). */
export const PRACTICE_SECONDS_PER_QUESTION = 90;

/** "PYQ, NEET 2018, question 42": an official past-paper question and where it was printed. */
export function pyqLabel(q: MockQuestion): string {
  return `PYQ, ${q.source.title}, question ${q.source.number}`;
}
