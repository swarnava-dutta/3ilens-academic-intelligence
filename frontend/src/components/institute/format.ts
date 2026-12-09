import type { Submission } from "@/lib/types";
import { toUtcIso } from "@/components/workspace/format";

export const DAY_MS = 24 * 3600 * 1000;

/** Whole percentage ("55%"): one precision for scores everywhere on staff pages. */
export function pctWhole(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? `${Math.round(value)}%` : "—";
}

/** Milliseconds of an ISO timestamp (UTC when the zone is missing); NaN when it does not parse. */
export function timeOf(iso: string | null | undefined): number {
  return iso ? new Date(toUtcIso(iso)).getTime() : Number.NaN;
}

/** "12 Dec 2026" for a date-only ISO string ("2026-12-12"), read as a local calendar day. */
export function calendarDay(date: string): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Whole days from `now` (local midnight) to a date-only string; negative when past. */
export function daysUntil(date: string, now: number): number {
  const due = new Date(`${date.slice(0, 10)}T00:00:00`).getTime();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.round((due - today.getTime()) / DAY_MS);
}

/** The percentage of a graded sheet (its stored value, else score over marks). */
export function sheetPct(s: Submission): number | null {
  if (typeof s.percentage === "number") return s.percentage;
  return s.total_score !== null && s.total_marks > 0 ? (s.total_score / s.total_marks) * 100 : null;
}

/** Same paper: the answer key's hash when the API sends it, else the key's id. */
export function paperKey(s: Pick<Submission, "rubric_hash" | "rubric_id">): string {
  return s.rubric_hash ? `h:${s.rubric_hash}` : `r:${s.rubric_id}`;
}

/** "3 Dec" for an ISO date or timestamp (the calendar day it names). */
export function shortDay(date: string | null | undefined): string {
  if (!date) return "—";
  const d = new Date(date.length <= 10 ? `${date}T00:00:00` : toUtcIso(date));
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** "+3 pts" / "−2 pts" / "0 pts" with a real minus sign. */
export function signedPts(value: number): string {
  const v = Math.round(value * 10) / 10;
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)} pts`;
}

const HONORIFIC = /^(dr|prof|mr|mrs|ms|miss|sir)\.?$/i;

/**
 * The name a greeting uses: "Dr. A. Rao (demo)" -> "Dr. Rao", "Meera Iyer" -> "Meera". A role label
 * rather than a person's name ("Institute owner") gives null, so the greeting stands alone.
 */
export function greetingName(name: string): string | null {
  const words = name.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  if (HONORIFIC.test(words[0])) {
    const title = words[0].replace(/\.?$/, ".");
    const last = words.length > 1 ? words[words.length - 1] : null;
    return last ? `${title.charAt(0).toUpperCase()}${title.slice(1)} ${last}` : null;
  }
  if (words.some((w) => /^[a-z]/.test(w))) return null;
  return words[0];
}

/** "Good morning" before 12:00, "Good afternoon" before 17:00, else "Good evening". */
export function greetingFor(hour: number): string {
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
