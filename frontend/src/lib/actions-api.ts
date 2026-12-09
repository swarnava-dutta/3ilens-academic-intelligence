// Plan actions: a report's recommended actions, done now or kept for a date (Pending actions).
// Routes: /api/students/{student_key}/actions and /api/actions/{id} (backend/routers/action_routes.py).
import axios from "axios";
import { API_BASE_URL } from "./api";
import { createTest } from "./tests-api";
import type { StudentAction } from "./types";

const api = axios.create({ baseURL: API_BASE_URL, timeout: 30_000 });
const studentArea = () => typeof window !== "undefined" && window.location.pathname.startsWith("/student");

export type PlanActionKind = "practice" | "review" | "reassess";
export type PlanActionStatus = "pending" | "done";

export type PlanAction = StudentAction;

/** A recommended action before it is kept or done. */
export type PlanActionDraft = Pick<PlanAction, "title" | "chapter" | "subject" | "kind" | "submission_id"> &
  Partial<Pick<PlanAction, "reason" | "priority" | "estimate_min">>;

/** Fired on window after any change, so every pending-actions list on the page reloads. */
export const PLAN_ACTIONS_EVENT = "3ilens:plan-actions";

function changed(action: PlanAction): PlanAction {
  window.dispatchEvent(new CustomEvent(PLAN_ACTIONS_EVENT, { detail: action }));
  return action;
}

/** Pending: by due date, overdue first, undated last. Done: newest first. */
export async function getPlanActions(studentKey: string, status: PlanActionStatus = "pending"): Promise<PlanAction[]> {
  if (studentArea()) return (await axios.get<PlanAction[]>("/student/api/actions", { params: { status }, timeout: 30_000 })).data;
  return (await api.get<PlanAction[]>(`/api/students/${encodeURIComponent(studentKey)}/actions`, { params: { status } }))
    .data;
}

/** Keep a draft for a date (pending) or record it as done. The same pending action again moves its date. */
export async function createPlanAction(
  studentKey: string,
  input: PlanActionDraft & { status?: PlanActionStatus; due_date?: string | null },
): Promise<PlanAction> {
  if (studentArea()) return changed((await axios.post<PlanAction>("/student/api/actions", input, { timeout: 30_000 })).data);
  return changed((await api.post<PlanAction>(`/api/students/${encodeURIComponent(studentKey)}/actions`, input)).data);
}

/** Complete, reopen or reschedule (due_date null: no date). */
export async function updatePlanAction(
  id: number,
  patch: { status?: PlanActionStatus; due_date?: string | null; reason?: string | null },
): Promise<PlanAction> {
  if (studentArea()) return changed((await axios.patch<PlanAction>(`/student/api/actions/${id}`, patch, { timeout: 30_000 })).data);
  return changed((await api.patch<PlanAction>(`/api/actions/${id}`, patch)).data);
}

/** Question-bank section of a report subject, or null when the bank has none. */
export function practiceSection(subject: string | null): string | null {
  const s = (subject ?? "").toLowerCase();
  if (s.includes("phys")) return "Physics";
  if (s.includes("chem")) return "Chemistry";
  if (s.includes("bot")) return "Botany";
  if (s.includes("zoo")) return "Zoology";
  if (s.includes("bio")) return "Biology";
  return null;
}

export const PRACTICE_QUESTIONS = 10;

/**
 * A 10-question practice test on the chapter (or on the whole subject when there is no chapter),
 * filed as the student's own test (origin "student"), so it stays off the institute's tests list.
 */
export async function createPractice(
  studentKey: string,
  action: Pick<PlanAction, "chapter" | "subject"> & Partial<Pick<PlanAction, "id" | "kind" | "submission_id">>,
  section: string,
) {
  const area = action.chapter ?? section;
  // A chapter is matched exactly; "Biology" draws from Botany and Zoology, so a chapter filed under
  // the other half is still found.
  const key = action.chapter && (section === "Botany" || section === "Zoology") ? "Biology" : section;
  return createTest({
    title: action.kind === "reassess" ? `Retest: ${area}` : `${area}: ${PRACTICE_QUESTIONS}-question practice`,
    origin: "student",
    student_key: studentKey,
    exclude_seen: true,
    action_id: action.id ?? null,
    prior_submission_id: action.submission_id ?? null,
    blueprint: { [key]: PRACTICE_QUESTIONS },
    ...(action.chapter ? { chapters: [action.chapter] } : {}),
  });
}

/** "2026-12-08" + 2 -> "2026-12-10". */
export function addDays(isoDay: string, days: number): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
