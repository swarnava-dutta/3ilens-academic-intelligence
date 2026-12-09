import type { staffRoutes } from "@/lib/staff-routes";
// Cohort-only presentation helpers. Shared formatters live in @/lib/format.
import { subjectSeries as chartSubjectSeries, type Series } from "@/components/charts/core";
import { numOrNull } from "@/lib/coerce";
import { clampPct, MINUS } from "@/lib/format";
import { masteryTone } from "@/lib/utils";

/** 12 -> "12", 12.345 -> "12.3" (drops trailing zeros). */
export function formatNumber(value: number | null | undefined, digits = 1): string {
  const v = numOrNull(value);
  if (v === null) return "—";
  return String(Number(v.toFixed(digits)));
}

/** Share of a whole as a 0-100 number; null when the whole is 0. */
export function shareOf(part: number, whole: number): number | null {
  const p = numOrNull(part);
  const w = numOrNull(whole);
  if (p === null || w === null || w <= 0) return null;
  return (p / w) * 100;
}

export function formatPct(value: number | null | undefined): string {
  const v = numOrNull(value);
  return v === null ? "—" : `${Math.round(v)}%`;
}

export function formatRoi(value: number | null | undefined): string {
  const v = numOrNull(value);
  if (v === null) return "—";
  return v >= 10 ? v.toFixed(1) : v.toFixed(2);
}

export function formatHours(value: number | null | undefined): string {
  const v = numOrNull(value);
  return v === null ? "—" : `${formatNumber(v)} h`;
}

export type Tone = "good" | "ok" | "weak";

export const TONES: Record<
  Tone,
  { label: string; range: string; bar: string; dot: string; chip: string }
> = {
  weak: {
    label: "Needs focus",
    range: "below 50%",
    bar: "bg-bad-600",
    dot: "bg-bad-600",
    chip: "bg-bad-50 text-bad-600 ring-bad-600/30",
  },
  ok: {
    label: "Developing",
    range: "50–74%",
    bar: "bg-warn-500",
    dot: "bg-warn-500",
    chip: "bg-warn-50 text-warn-700 ring-warn-500/40",
  },
  good: {
    label: "Strong",
    range: "75% and above",
    bar: "bg-ok-600",
    dot: "bg-ok-600",
    chip: "bg-ok-50 text-ok-600 ring-ok-600/30",
  },
};

export function toneFor(mastery: number | null | undefined) {
  return TONES[masteryTone(clampPct(mastery))];
}

/** Threshold used for the "strong" reference line (matches masteryTone in @/lib/utils). */
export const MASTERY_TARGET = 75;

// --------------------------------------------------------------------------- //
// Cohort page formatting (one decimal in tiles and sentences, whole numbers in tables)
// --------------------------------------------------------------------------- //
/** 5.9 -> "+5.9", -1.5 -> "−1.5" (real minus sign). */
export function signed1(value: number | null | undefined): string {
  const v = numOrNull(value);
  if (v === null) return "—";
  const text = Math.abs(v).toFixed(1);
  return v > 0 ? `+${text}` : v < 0 ? `${MINUS}${text}` : text;
}

/**
 * The colour of a change in points, by the same rule as Students (roster trend): +5 or more is
 * better, −5 or less is worse, anything between is steady and stays neutral. One rule, so a −0.4
 * never reads as a decline on one page and as steady on another.
 */
export const STEADY_PTS = 5;

export function changeTone(value: number | null | undefined): "ok" | "bad" | "neutral" {
  const v = numOrNull(value);
  if (v === null) return "neutral";
  return v >= STEADY_PTS ? "ok" : v <= -STEADY_PTS ? "bad" : "neutral";
}

/** Text colour class for a change in points (see changeTone). */
export function changeText(value: number | null | undefined): string {
  const t = changeTone(value);
  return t === "ok" ? "text-ok-600" : t === "bad" ? "text-bad-600" : "text-fg-muted";
}

/** Signed change in percentage points: "+5.9 pts". */
export function pts(value: number | null | undefined): string {
  const v = numOrNull(value);
  return v === null ? "—" : `${signed1(v)} pts`;
}

/** Marks lost as a negative number with the real minus: 39 -> "−39". */
export function lost(value: number | null | undefined): string {
  const v = numOrNull(value);
  if (v === null) return "—";
  return v === 0 ? "0" : `${MINUS}${formatNumber(Math.abs(v))}`;
}

const IST: Intl.DateTimeFormatOptions = { timeZone: "Asia/Kolkata" };

function parseIso(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(/(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "24 Nov" (IST, like the owner page). */
export function dayMonth(iso: string | null | undefined): string {
  const d = parseIso(iso);
  return d ? d.toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short" }) : "—";
}

/** "24 Nov 2026" (IST). */
export function fullDate(iso: string | null | undefined): string {
  const d = parseIso(iso);
  return d ? d.toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric" }) : "—";
}

/** "n of N students". */
export function nOf(n: number, total: number, word = "student"): string {
  return `${n} of ${total} ${total === 1 ? word : `${word}s`}`;
}

/** Bins of the class distribution: [0,20) [20,40) [40,60) [60,80) [80,100]. */
export const BINS = [
  { label: "<20%", lo: 0, hi: 20 },
  { label: "20–39%", lo: 20, hi: 40 },
  { label: "40–59%", lo: 40, hi: 60 },
  { label: "60–79%", lo: 60, hi: 80 },
  { label: "80%+", lo: 80, hi: 101 },
] as const;

export function binOf(pct: number): number {
  return BINS.findIndex((b) => pct >= b.lo && pct < b.hi);
}

export const RETEACH_LINE = 60;

/** The urgency rule in the page's words (chapters, not topics). */
export const COHORT_URGENCY_RULE =
  "70% or more is on track, 55% to under 70% needs attention, below 55% is at risk; one level worse when 2 or more chapters are below 40%";

/** At least a third of the students who sat a chapter (2 or more) below the re-teach line. */
export const RETEACH_RULE = `a third or more of the students who sat it (2 or more) below ${RETEACH_LINE}%`;

/** Link text: the one accent (6.1:1 on white, 5.6:1 on the canvas). */
export const LINK_TEXT = "text-accent-600 hover:text-accent-700";
export const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** A filter toggle on the canvas (40 px on phones): selected is the accent tint, never a dark fill. */
export const CHIP =
  "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border px-3 text-dense font-medium " +
  "transition-colors duration-150 ease-out sm:min-h-8 " +
  FOCUS_RING;
export const CHIP_ON = "border-accent-600 bg-accent-50 text-accent-800";
export const CHIP_OFF = "border-line-strong bg-surface text-fg hover:bg-canvas";

/** The shared Popover's panel on this page, sized for a short form or note. */
export const POPOVER_PANEL = "min-w-0 w-[min(22rem,calc(100vw-2rem))] p-3 text-sm text-fg print:block";

const LOW_CHAPTER = 40;

export type ChapterTone = "low" | "under" | "ok";

/**
 * Chapter colours on the cohort page follow the re-teach line, so a 58% chapter reads as "below
 * the line" (bad below 40%, warn 40-59%, ok 60% and above; bars themselves use the subject colour). The 50 / 75 mastery bands stay on
 * the student report.
 */
export const CHAPTER_TONES: Record<ChapterTone, { label: string; bar: string; chip: string }> = {
  low: { label: `Below ${LOW_CHAPTER}%`, bar: "bg-bad-600", chip: "bg-bad-50 text-bad-600" },
  under: { label: `${LOW_CHAPTER}–${RETEACH_LINE - 1}%`, bar: "bg-warn-500", chip: "bg-warn-50 text-warn-700" },
  ok: { label: `${RETEACH_LINE}% or more`, bar: "bg-ok-600", chip: "bg-ok-50 text-ok-600" },
};


function chapterToneKey(value: number | null | undefined): ChapterTone {
  const v = clampPct(value);
  return v < LOW_CHAPTER ? "low" : v < RETEACH_LINE ? "under" : "ok";
}

export function chapterTone(value: number | null | undefined) {
  return CHAPTER_TONES[chapterToneKey(value)];
}

/** NEET chapter weight (0-1 share of the exam) as "3.3%"; "—" when not in the chapter table. */
export function neetWeight(value: number | null | undefined): string {
  const v = numOrNull(value);
  return v === null ? "—" : `${(v * 100).toFixed(1)}%`;
}

/**
 * Chart series of a subject (the colour follows the subject everywhere, as in the charts): 1 Physics,
 * 2 Chemistry, 3 Botany or combined Biology, 4 Zoology; anything else is the context grey.
 */
export function subjectSeries(subject: string | null | undefined): Series {
  return chartSubjectSeries(subject) ?? "context";
}

const SUBJECT_FILL: Record<string, string> = {
  "1": "bg-series-1",
  "2": "bg-series-2",
  "3": "bg-series-3",
  "4": "bg-series-4",
  context: "bg-series-context",
};

/** Background class of a subject's series colour ("bg-series-2" for Chemistry). */
export function subjectFill(subject: string | null | undefined): string {
  return SUBJECT_FILL[String(subjectSeries(subject))];
}

/** A student's report opened from this faculty page: the teacher view (keeps the staff navigation). */
export function reportHref(staff: ReturnType<typeof staffRoutes>, submissionId: number, hash = ""): string {
  return staff.report(submissionId, { hash });
}
