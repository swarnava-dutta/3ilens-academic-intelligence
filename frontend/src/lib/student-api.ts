// The student area's sheets and history are scoped by the signed-in session on the server.
import axios from "axios";
import { getMyHistoryScoped, getMySubmissionsScoped, studentRequest } from "./me-api";
import { createTest } from "./tests-api";
import type { AssignedTest, HistoryEntry, Submission, TestInput, TestSummary } from "./types";

/** The session fields the student area reads (useSession() gives them). */
export interface StudentIdentity {
  name: string;
  /** Submission.student_ref of this student. */
  studentKey: string | null;
  batchId: number;
  demo: boolean;
  /** Sign-in email: tests assigned straight to this address are listed for this student. */
  email?: string | null;
}

export const studentScope = (me: StudentIdentity): string => JSON.stringify([me.studentKey, me.batchId, me.demo, me.email?.toLowerCase() ?? null]);

const isMine = (me: StudentIdentity) => (s: Pick<Submission, "student_ref" | "is_demo">) =>
  !!me.studentKey && s.student_ref === me.studentKey && s.is_demo === me.demo;

/** Every sheet of this student (uploads and online attempts), newest first, in any state. */
export async function getMySubmissions(me: StudentIdentity): Promise<Submission[]> {
  if (!me.studentKey) return [];
  const all = await getMySubmissionsScoped(studentScope(me));
  return all.filter(isMine(me)).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** This student's graded tests, oldest first (GET /api/students/{ref}/history). */
export async function getMyHistory(me: StudentIdentity): Promise<HistoryEntry[]> {
  if (!me.studentKey) return [];
  const rows = await getMyHistoryScoped(studentScope(me));
  return [...rows].sort((a, b) => a.date.localeCompare(b.date));
}

/** The saved test an online attempt was filed from ("Online test 12 - Name.pdf"), else null. */
export function onlineTestId(sub: Pick<Submission, "original_filename">): number | null {
  const m = /^Online test (\d+) - /.exec(sub.original_filename ?? "");
  return m ? Number(m[1]) : null;
}

/** testId -> this student's latest online attempt at it (its graded sheet). */
export function attemptsByTest(submissions: Submission[]): Map<number, Submission> {
  const out = new Map<number, Submission>();
  for (const sub of submissions) {
    const id = onlineTestId(sub);
    if (id !== null && !out.has(id)) out.set(id, sub); // newest first
  }
  return out;
}

export function seenReports(studentKey: string): Set<number> {
  try {
    const raw = window.localStorage.getItem(`3ilens:seen-reports:${studentKey}`);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids.filter((id): id is number => Number.isInteger(id)) : []);
  } catch {
    return new Set();
  }
}

export function markReportSeen(studentKey: string, id: number): void {
  try {
    const ids = [...seenReports(studentKey), id];
    window.localStorage.setItem(`3ilens:seen-reports:${studentKey}`, JSON.stringify([...new Set(ids)]));
    // Same-tab listeners (the My Results badge) hear it too; the browser only fires "storage" in other tabs.
    window.dispatchEvent(new StorageEvent("storage", { key: `3ilens:seen-reports:${studentKey}` }));
  } catch {
    // Storage may be unavailable in a private window.
  }
}

/** Tests assigned to the student's batch, by due date, each with the student's latest attempt. */
export async function getMyAssignments(me: StudentIdentity): Promise<AssignedTest[]> {
  if (!me.studentKey) return [];
  return studentRequest(`${studentScope(me)}:assignments`, async () =>
    (await axios.get<AssignedTest[]>("/student/api/assignments", { timeout: 30_000 })).data);
}

/**
 * The student's own tests, newest first. Browser history cannot establish ownership.
 */
export async function getMyPracticeTests(me: StudentIdentity, attempted: readonly number[] = []): Promise<TestSummary[]> {
  void attempted;
  if (!me.studentKey) return [];
  const tests = await studentRequest(`${studentScope(me)}:practice-tests`, async () =>
    (await axios.get<TestSummary[]>("/student/api/tests", { timeout: 30_000 })).data);
  return tests
    .filter((t) => t.origin === "student" && t.student_key === me.studentKey)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
}

/**
 * Generate a test from the question bank as this student. The reply never holds the answer key (the
 * API sends it only to staff who ask for it): it comes back with the scored attempt. The test is
 * marked as the student's own, so it stays off the institute's list.
 */
export async function createMyTest(me: StudentIdentity, input: TestInput) {
  if (!me.studentKey) throw new Error("Sign in with your student account to create a test.");
  return createTest(input);
}
