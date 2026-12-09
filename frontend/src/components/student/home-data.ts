// Figures for the student home (the demo dashboard), computed only from the student's own reports,
// history and the measured NEET weightage. Nothing here estimates a readiness score (decision D13).
import { BookOpen, CalendarDays, ChartColumn, LayoutGrid, TrendingUp, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Tone } from "@/components/ui";
import type { HistoryEntry, PlanAction, Result, RiskLevel, Urgency, WeightageMatrix } from "@/lib/types";
import { STEP_LABEL, bySubjectOrder } from "@/components/plan/plan-parts";
import { comparable, papersOnly } from "./format";

export type HomeView = "exam" | "topics" | "roi" | "errors" | "plan" | "trend";

export const VIEWS: readonly { key: HomeView; label: string; Icon: LucideIcon }[] = [
  { key: "exam", label: "Exam & Syllabus", Icon: BookOpen },
  { key: "topics", label: "Topic Performance", Icon: ChartColumn },
  { key: "roi", label: "Exam Priorities", Icon: LayoutGrid },
  { key: "errors", label: "Error Intelligence", Icon: TriangleAlert },
  { key: "plan", label: "Study Plan", Icon: CalendarDays },
  { key: "trend", label: "Mock Trend", Icon: TrendingUp },
];

export function viewOf(value: string | null): HomeView | null {
  return VIEWS.find((v) => v.key === value)?.key ?? null;
}

/** NEET today: 180 questions to answer, 45 per section, +4 / −1 (720 marks). */
export const NEET_SECTIONS = [
  { subject: "Physics", questions: 45, marks: 180 },
  { subject: "Chemistry", questions: 45, marks: 180 },
  { subject: "Botany", questions: 45, marks: 180 },
  { subject: "Zoology", questions: 45, marks: 180 },
] as const;
export const NEET_MARKS = 720;

/** Mastery below this is a critical risk area (the urgency rule's line). */
export const CRITICAL = 40;
/** Mastery at or above this is a strength (the plan's "weak" line). */
export const STRONG = 70;

export const BAND_LABEL: Record<Urgency, string> = { on_track: "On track", needs_attention: "Needs attention", at_risk: "At risk" };
export const BAND_TONE: Record<Urgency, "ok" | "warn" | "bad"> = { on_track: "ok", needs_attention: "warn", at_risk: "bad" };
export const RISK_TONE: Record<RiskLevel, Tone> = { low: "ok", medium: "warn", high: "bad" };
export const RISK_LABEL: Record<RiskLevel, string> = { low: "Low", medium: "Moderate", high: "High" };

/** "Good morning / afternoon / evening" by the hour on the viewer's clock. */
export function partOfDay(hour: number): string {
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

/** The band of a report: its key, label, observed % and the On-track line. */
export function bandOf(result: Result) {
  const key = result.score_band?.key ?? result.urgency;
  return {
    key,
    label: result.score_band?.label ?? BAND_LABEL[key],
    tone: BAND_TONE[key],
    pct: result.score_band?.pct ?? result.percentage,
    target: result.score_band?.target_pct ?? 70,
  };
}

/** How many questions stand behind a chapter's figure: the same 3-question line as the report. */
export function evidenceOf(n: number): { label: string; tone: Tone } {
  return n >= 6 ? { label: "High", tone: "ok" } : n >= 3 ? { label: "Moderate", tone: "warn" } : { label: "Limited", tone: "bad" };
}

export interface TopicRow {
  topic: string;
  subject: string;
  /** Share of NEET marks, 0-100. */
  weight: number;
  examMarks: number | null;
  mastery: number;
  n: number;
  /** Answered share of the chapter's questions, 0-100. */
  attempted: number;
  step: PlanAction | null;
  roi: number | null;
  rank: number | null;
}

/** Every assessed chapter with its plan row: weight, mastery, evidence and the plan's step, by ROI. */
export function topicRows(result: Result): TopicRow[] {
  const plan = new Map(result.study_plan.topics.map((t) => [`${t.subject}|${t.topic}`.toLowerCase(), t]));
  return result.topic_mastery
    .filter((t) => t.n > 0)
    .map((t) => {
      const p = plan.get(`${t.subject}|${t.topic}`.toLowerCase());
      const examMarks = p?.exam_marks ?? null;
      return {
        topic: t.topic,
        subject: t.subject,
        weight: examMarks !== null ? (100 * examMarks) / NEET_MARKS : 100 * (t.weightage ?? 0),
        examMarks,
        mastery: t.mastery,
        n: t.n,
        attempted: t.n ? (100 * (t.n - t.blank)) / t.n : 0,
        step: p?.action ?? null,
        roi: p?.roi ?? null,
        rank: p?.rank ?? null,
      };
    })
    .sort((a, b) => (b.roi ?? -1) - (a.roi ?? -1) || a.mastery - b.mastery || a.topic.localeCompare(b.topic));
}

export function stepText(step: PlanAction | null, mastery: number): string {
  if (step && step !== "none") return STEP_LABEL[step];
  return mastery >= STRONG ? "Keep warm" : "Practise";
}

/** Strengths (mastery >= 70, best first) and gaps (below 70, weakest first), three each. */
export function strengthsAndGaps(result: Result) {
  const rows = result.topic_mastery.filter((t) => t.n > 0);
  return {
    strengths: rows.filter((t) => t.mastery >= STRONG).sort((a, b) => b.mastery - a.mastery),
    gaps: rows.filter((t) => t.mastery < STRONG).sort((a, b) => a.mastery - b.mastery),
  };
}

export interface PatternRow {
  key: string;
  label: string;
  figure: string;
  impact: RiskLevel | null;
  note: string;
}

/** The answer patterns behind the lost marks, from this paper's pattern checks. */
export function patternRows(result: Result): PatternRow[] {
  const out: PatternRow[] = [];
  const neg = result.patterns?.negative_marking;
  if (neg) {
    out.push({ key: "negative", label: "Negative marking", figure: `${round1(neg.marks_lost)} marks lost`, impact: neg.risk, note: neg.recommendation });
  }
  const fatigue = result.patterns?.fatigue;
  if (fatigue) {
    const drop = Math.round(fatigue.drop_pts);
    const blankRise = Math.round(100 * (fatigue.late_blank_rate - fatigue.early_blank_rate));
    out.push({
      key: "pace",
      label: "Late-paper drop",
      figure: drop > 0 ? `${drop} pts lower late` : fatigue.flagged ? blankRise > 0 ? `Late blanks up ${blankRise} pts` : "Late-paper pacing flagged" : "No drop late",
      impact: drop > 0 && fatigue.flagged ? fatigue.severity : "low",
      note: fatigue.recommendation,
    });
  }
  const critical = result.topic_mastery.filter((t) => t.n > 0 && t.mastery < CRITICAL).length;
  out.push({
    key: "concept",
    label: "Concept gaps",
    figure: `${critical} ${critical === 1 ? "chapter" : "chapters"} below ${CRITICAL}%`,
    impact: critical >= 3 ? "high" : critical ? "medium" : "low",
    note: result.patterns?.transfer?.summary ?? "",
  });
  const confusions = result.confusions?.length ?? 0;
  if (confusions) {
    out.push({
      key: "confusion",
      label: "Mixed-up concepts",
      figure: `${confusions} ${confusions === 1 ? "pair" : "pairs"}`,
      impact: confusions >= 3 ? "medium" : "low",
      note: result.confusions.slice(0, 2).map((c) => `${c.concept_a} vs ${c.concept_b}`).join("; "),
    });
  }
  return out;
}

/** Right, wrong and blank answers of a paper (bonus questions left out). */
export function outcomes(result: Result) {
  const c = result.outcome_counts;
  const right = c.right ?? Math.max(0, c.full - (c.bonus ?? 0));
  const wrong = c.wrong ?? c.zero;
  const blank = c.blank;
  return { right, wrong, blank, lost: wrong + blank, attempted: c.attempted ?? right + wrong };
}

export function round1(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** Tests like the latest one, oldest first: the trend line (different shapes never join it). */
export function trendSeries(history: HistoryEntry[], latest: HistoryEntry | null): HistoryEntry[] {
  return latest ? papersOnly(history).filter((p) => comparable(p, latest)) : [];
}

export interface SubjectSyllabus {
  subject: string;
  chapters: number;
  assessed: number;
}

/**
 * Syllabus chapters by subject from the weightage matrix (grouping rows left out) and how many of
 * them any graded paper has tested so far. Untested chapters are "not assessed", never weak.
 */
export function syllabusCoverage(matrix: WeightageMatrix | null, history: HistoryEntry[]): { subjects: SubjectSyllabus[]; chapters: number; assessed: number } | null {
  if (!matrix) return null;
  const tested = new Set(papersOnly(history).flatMap((h) => h.chapters ?? []).map((c) => c.trim().toLowerCase()));
  const by = new Map<string, SubjectSyllabus>();
  for (const c of matrix.chapters) {
    if (c.rollup) continue;
    const row = by.get(c.subject) ?? { subject: c.subject, chapters: 0, assessed: 0 };
    row.chapters += 1;
    if ([c.chapter, ...(c.aliases ?? [])].some((name) => tested.has(name.trim().toLowerCase()))) row.assessed += 1;
    by.set(c.subject, row);
  }
  const subjects = [...by.values()].sort((a, b) => bySubjectOrder(a.subject, b.subject));
  return {
    subjects,
    chapters: subjects.reduce((sum, s) => sum + s.chapters, 0),
    assessed: subjects.reduce((sum, s) => sum + s.assessed, 0),
  };
}
