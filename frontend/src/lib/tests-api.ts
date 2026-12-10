// Saved tests: question papers kept for online attempts, printed copies and batch assignments
// (/api/tests, /api/assignments). Plan actions (/api/students/{key}/actions) live in their own module.
// The shapes are in lib/types.ts (the contract); they are re-exported here so imports keep working.
import axios from "axios";
import { API_BASE_URL } from "./api";
import { staffKeyPdfUrl } from "./gated-api";
import type {
  AssignedTest,
  AssignmentOut,
  AttemptInput,
  AttemptOut,
  AttemptRow,
  BankChapter,
  Batch,
  DashboardFilters,
  SectionScore,
  TestInput,
  TestOrigin,
  TestOut,
  TestSummary,
} from "./types";

export type {
  BankChapter,
  AssignedAttempt,
  AssignedTest,
  AssignmentInput,
  AssignmentOut,
  AttemptInput,
  AttemptOut,
  AttemptRow,
  SectionScore,
  TestInput,
  TestKind,
  TestOrigin,
  TestOut,
  TestSummary,
} from "./types";

/** The old name of SectionScore. */
export type SectionTally = SectionScore;

const api = axios.create({ baseURL: API_BASE_URL, timeout: 30_000 });

/** Absolute URL for links the browser opens directly (PDFs, question images). */
export function apiUrl(path: string): string {
  return `${API_BASE_URL.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

/** qid -> chosen letters ([] or missing = not answered). */
export type Answers = Record<string, string[]>;

/**
 * Save a test drawn from the bank. The response has no answer key (the key-bearing read is
 * getTestWithKey in lib/gated-api.ts, for staff). A student's own test sends origin "student" with
 * their student_key, so it stays off the institute's list.
 */
export async function createTest(input: TestInput): Promise<TestOut> {
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/student")) {
    const { origin, student_key, ...request } = input;
    void origin;
    void student_key;
    return (await axios.post<TestOut>("/student/api/tests", request, { timeout: 30_000 })).data;
  }
  return (await api.post<TestOut>("/api/tests", input)).data;
}

/** Saved tests, newest first. origin "staff": the institute's list; "student" with a key: one student's own. */
export async function getTests(filter: { origin?: TestOrigin; student_key?: string; branch_id?: number } = {}): Promise<TestSummary[]> {
  return (await api.get<TestSummary[]>("/api/tests", { params: filter })).data;
}

/** forStudent: no answer key and no solutions in the payload. */
export async function getTest(id: number | string, forStudent = false): Promise<TestOut> {
  return (await api.get<TestOut>(`/api/tests/${id}`, { params: forStudent ? { for: "student" } : {} })).data;
}

export function paperPdfUrl(id: number | string): string {
  return apiUrl(`/api/tests/${id}/paper.pdf`);
}

/** Staff only: served by the web app after a session check (lib/gated-api.ts), not by the backend directly. */
export function keyPdfUrl(id: number | string): string {
  return staffKeyPdfUrl(id);
}

export async function getAssignments(testId: number | string): Promise<AssignmentOut[]> {
  return (await api.get<AssignmentOut[]>(`/api/tests/${testId}/assignments`)).data;
}

export async function createAssignment(
  testId: number | string,
  input: { batch_id: number; due_date: string },
): Promise<AssignmentOut> {
  return (await api.post<AssignmentOut>(`/api/tests/${testId}/assignments`, input)).data;
}

/** Every batch assignment by due date (one batch with batch_id); with student_key, that student's latest attempt. */
export async function getAssignedTests(
  filter: { batch_id?: number | null; student_key?: string | null } = {},
): Promise<AssignedTest[]> {
  const params: Record<string, string | number> = {};
  if (filter.batch_id != null) params.batch_id = filter.batch_id;
  if (filter.student_key) params.student_key = filter.student_key;
  return (await api.get<AssignedTest[]>("/api/assignments", { params })).data;
}

export async function getAttempts(testId: number | string): Promise<AttemptRow[]> {
  return (await api.get<AttemptRow[]>(`/api/tests/${testId}/attempts`)).data;
}

/**
 * Submit straight to the backend (no key comes back). Pages submit through lib/gated-api.ts
 * (submitAttemptAs), which files a student's attempt under the signed-in name and returns the key.
 */
export async function submitAttempt(testId: number | string, input: AttemptInput): Promise<AttemptOut> {
  return (await api.post<AttemptOut>(`/api/tests/${testId}/attempts`, input)).data;
}

/** Batches to assign a test to (GET /api/filters). */
export async function getBatches(): Promise<Batch[]> {
  return (await api.get<DashboardFilters>("/api/filters")).data.batches;
}

/** Each section's chapters with how many questions a practice test can draw from each (the builder's picker). */
export async function getBankChapters(includeOutOfSyllabus = false): Promise<BankChapter[]> {
  return (
    await api.get<BankChapter[]>("/api/question-bank/chapters", {
      params: includeOutOfSyllabus ? { include_out_of_syllabus: true } : {},
    })
  ).data;
}
