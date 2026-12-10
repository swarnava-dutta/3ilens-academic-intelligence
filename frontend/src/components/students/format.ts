import type { staffRoutes } from "@/lib/staff-routes";
// Formatting helpers for /students (one place, so cards, tables, the drawer and the CSV agree).
import { urgencyOf } from "@/components/shared/urgency-badge";
import { pct1, plural } from "@/lib/format";
import type { InterventionKind, OutcomeStatus, RosterRow, Trend, Urgency } from "@/lib/types";

/** Backend roster.py constants (kept in sync by hand; the API does the classifying). */
export const TREND_PTS = 5;
export const SMALL_TEST_QUESTIONS = 10;
export const WEAK_MASTERY = 60;
const VERY_WEAK_MASTERY = 40;

const IST = "Asia/Kolkata";

/** "1 mark" / "2.5 marks" (number via fmtMarks). */
export function marksWord(n: number): string {
  return `${fmtMarks(n)} mark${Math.abs(n) === 1 ? "" : "s"}`;
}

/** Marks: 402 -> "402", 12.5 -> "12.5", negatives with a real minus sign. */
export function fmtMarks(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return String(Number(n.toFixed(2))).replace(/^-/, "−");
}

/** Signed delta with one decimal: +8.3, −7.2, 0.0 (always a sign or a zero). */
export function fmtDelta(n: number): string {
  const v = Number(n.toFixed(1));
  if (v > 0) return `+${v.toFixed(1)}`;
  if (v < 0) return `−${Math.abs(v).toFixed(1)}`;
  return "0.0";
}

/** "24 Nov" in India Standard Time. */
export function fmtDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short" }).format(d);
}

/** "27 Nov 2026" in India Standard Time. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short", year: "numeric" }).format(d);
}

/** ISO date (YYYY-MM-DD) in IST, for the CSV. */
export function isoDay(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Today in IST as YYYY-MM-DD (date inputs). */
export function todayIst(): string {
  return isoDay(new Date().toISOString());
}

/** Same rule as the backend (sittings.short_test_name): "NEET MCQ Practice - Mock 09 (sample)" ->
 * "Mock 09"; "Biology - Genetics" stays whole (its last part names a chapter). A trailing version
 * ("… v1", as outcome labels carry) is dropped too. */
export function shortTest(name: string): string {
  const text = name
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+v\d+$/i, "")
    .replace(/\s*\((?:sample|demo)\)\s*$/i, "");
  const at = text.lastIndexOf(" - ");
  if (at > 0) {
    const tail = text.slice(at + 3).trim();
    if (/\d/.test(tail)) return tail;
  }
  return text;
}

/** The short label of a roster paper (server short_name, else derived). */
export function shortOf(p: { test_name: string; short_name?: string }): string {
  return p.short_name || shortTest(p.test_name);
}

/** Test name, plus the version only when several versions of that name are in scope. */
export function testLabel(name: string, version: string, versioned: Set<string>): string {
  return versioned.has(name) && version ? `${name} ${version}` : name;
}

/** Short test label for tight cells ("Mock 09", "Biology - Genetics"), versioned like testLabel. */
export function shortLabel(
  p: { test_name: string; short_name?: string; test_version: string },
  versioned: Set<string>,
): string {
  const short = shortOf(p);
  return versioned.has(p.test_name) && p.test_version ? `${short} ${p.test_version}` : short;
}

/** Test names that appear with 2+ versions among the given papers. */
export function versionedNames(rows: RosterRow[]): Set<string> {
  const versions = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.latest) continue;
    const set = versions.get(r.latest.test_name) ?? new Set<string>();
    set.add(r.latest.test_version);
    versions.set(r.latest.test_name, set);
  }
  return new Set([...versions].filter(([, v]) => v.size > 1).map(([name]) => name));
}

/** A student name that is really an uploaded file name ("2016 Editable (1)", "scan_04.pdf"). */
export function looksLikeFileName(name: string): boolean {
  return /(editable|scan|img|\(\d+\)|\.pdf)/i.test(name);
}

/** URL value of the drawer param: "ref" for real students, "demo:ref" for synthetic ones. */
export function studentParam(row: Pick<RosterRow, "student_ref" | "is_demo">): string {
  return row.is_demo ? `demo:${row.student_ref}` : row.student_ref;
}

export function rowKey(row: Pick<RosterRow, "student_ref" | "is_demo">): string {
  return `${row.is_demo ? "d" : "r"}:${row.student_ref}`;
}

/** Status colours (state tokens): squares in legends and chart dots, never a dot before a name. */
export const URGENCY_DOT: Record<Urgency, string> = {
  at_risk: "bg-bad-600",
  needs_attention: "bg-warn-500",
  on_track: "bg-ok-600",
};

/** The same state tokens as CSS values, for SVG marks (bad-600, warn-500, ok-600). */
export const URGENCY_COLOR: Record<Urgency, string> = {
  at_risk: "var(--color-bad-600)",
  needs_attention: "var(--color-warn-500)",
  on_track: "var(--color-ok-600)",
};

export const TREND_TEXT: Record<Trend, string> = {
  improving: "text-ok-600",
  slipping: "text-bad-600",
  steady: "text-fg-muted",
};

export const KIND_LABELS: Record<InterventionKind, string> = {
  nudge: "Nudge",
  study_focus: "Study focus",
  class_intervention: "Class intervention",
  custom: "Custom",
};

export const OUTCOME_LABELS: Record<OutcomeStatus, string> = {
  pending: "Pending",
  improved: "Improved",
  flat: "No change",
  declined: "Declined",
  not_assessed: "Not re-tested",
};

/** Tag tones for an action's outcome (tone-50 background, tone text). */
export const OUTCOME_STYLES: Record<OutcomeStatus, string> = {
  pending: "bg-line-soft text-fg-muted",
  improved: "bg-ok-50 text-ok-600",
  flat: "bg-line-soft text-fg-muted",
  declined: "bg-bad-50 text-bad-600",
  not_assessed: "bg-line-soft text-fg-muted",
};

/** Mastery state colour on the page's own cut-offs: below 40% (very weak) bad, below 60% (weak)
 * warn, else ok, so a mark's colour always agrees with the "below 60%" counts. */
export function masteryFill(mastery: number): string {
  if (mastery >= WEAK_MASTERY) return "bg-ok-600";
  if (mastery >= VERY_WEAK_MASTERY) return "bg-warn-500";
  return "bg-bad-600";
}

/** The weakest chapter on the latest paper: the lowest score, and of equal scores the one with the
 * most questions (a 4-question 0% says more than a 1-question 0%). */
export function weakestTopic(row: RosterRow): RosterRow["topics"][number] | null {
  if (row.topics.length === 0) return null;
  return row.topics.reduce((best, t) => (t.mastery < best.mastery || (t.mastery === best.mastery && t.n > best.n) ? t : best));
}

/** " · 33 chapters below 60%" (the re-teach line), or "" when none is. */
export function belowLine(row: RosterRow): string {
  return row.weak_count > 0 ? ` · ${plural(row.weak_count, "chapter")} below ${WEAK_MASTERY}%` : "";
}

/** Whole percentage for scores and mastery on this page: 55.4 -> "55%"; "—" when unknown. */
export function pct0(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? pct1(value) : "—";
}

/** A report link for faculty: staff always land in the teacher view (the shared student link has no view). */
export function reportHref(staff: ReturnType<typeof staffRoutes>, submissionId: number, hash?: string): string {
  return staff.report(submissionId, { hash });
}

/** Subject colour (chart series tokens; a colour follows the subject, never its rank). */
export function subjectColor(subject: string): string {
  const s = subject.trim().toLocaleLowerCase();
  if (s.startsWith("phys")) return "var(--color-series-1)";
  if (s.startsWith("chem")) return "var(--color-series-2)";
  if (s.startsWith("bot") || s.startsWith("bio")) return "var(--color-series-3)";
  if (s.startsWith("zoo")) return "var(--color-series-4)";
  return "var(--color-series-context)";
}

/** "32 chapters below 40%" only when that rule moved the status (the score alone decides it
 * otherwise, and the score is already in the row); "" when the score band decided. */
export function shortReason(row: RosterRow): string {
  if (!row.latest) return "";
  if (row.latest.urgency !== urgencyOf(row.latest.pct)) {
    return `${plural(row.very_weak_count, "chapter")} below ${VERY_WEAK_MASTERY}%`;
  }
  return "";
}

/** Why a flagged student is on the "Act on first" list, in plain words (the server's tiers 1-4). */
export function whyFirst(row: RosterRow): string {
  const latest = row.latest;
  if (!latest) return "";
  const since = row.actions.since_latest;
  const day = fmtDay(latest.date);
  const small = latest.questions < SMALL_TEST_QUESTIONS ? `, on a ${latest.questions}-question test` : "";
  const move =
    row.trend === "slipping" && row.delta_pct !== null
      ? `, down ${Math.abs(row.delta_pct).toFixed(1)} points`
      : row.trend === "improving" && row.delta_pct !== null
        ? `, up ${row.delta_pct.toFixed(1)} points`
        : "";
  if (latest.urgency === "at_risk" && since === 0) return `At risk on the ${day} paper, no action yet${move}${small}`;
  if (row.trend === "slipping" && row.delta_pct !== null && row.previous) {
    return `Down ${Math.abs(row.delta_pct).toFixed(1)} points since ${shortOf(row.previous)}${small}`;
  }
  if (latest.urgency === "needs_attention" && row.very_weak_count >= 2 && since === 0) {
    return `${plural(row.very_weak_count, "chapter")} below ${VERY_WEAK_MASTERY}% on the ${day} paper, no action yet${small}`;
  }
  if (latest.urgency === "at_risk") {
    const last = row.actions.last;
    return last ? `At risk, action on ${last.topic} logged ${fmtDay(last.applied_at)}${move}` : `At risk, action logged${move}`;
  }
  return row.priority.reason.replaceAll(" · ", ", ");
}

/** The roster row's "Why first": only what its Status, Change and Action cells do not already say (a
 * drop since a comparable paper, or 2+ chapters below 40%); "" for at risk with or without an action. */
export function whyFirstExtra(row: RosterRow): string {
  if (row.priority.tier === 2 && row.delta_pct !== null && row.previous) {
    return `Down ${Math.abs(row.delta_pct).toFixed(1)} points since ${shortOf(row.previous)}`;
  }
  if (row.priority.tier === 3) return `${plural(row.very_weak_count, "chapter")} below ${VERY_WEAK_MASTERY}%`;
  return "";
}

/** "Mock 08 (12 questions, 48 marks)" for a previous paper of a different kind. */
export function previousKind(p: { test_name: string; short_name?: string; questions: number; total_marks: number }): string {
  return `${shortOf(p)} (${plural(p.questions, "question")}, ${fmtMarks(p.total_marks)} marks)`;
}
