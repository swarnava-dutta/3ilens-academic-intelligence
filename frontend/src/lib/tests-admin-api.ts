import axios from "axios";
import { API_BASE_URL, getSubmissions } from "./api";
import { uploadTestSheet } from "./sheets-api";
import type { StudentLookup } from "./recipients";
import type { AssignmentInput, AssignmentOut, AssignmentPatch, Submission, TestApproveInput, TestSummary } from "./types";

const api = axios.create({ baseURL: API_BASE_URL, timeout: 30_000 });
const site = axios.create({ timeout: 30_000 });

export async function lookupStudents(emails: string[]): Promise<StudentLookup[]> {
  return (await site.post<{ students: StudentLookup[] }>("/institute/api/students/lookup", { emails })).data.students;
}

export async function approveTest(id: number | string, reviewerName: string): Promise<TestSummary> {
  const input: TestApproveInput = { reviewer_name: reviewerName };
  return (await api.post<TestSummary>(`/api/tests/${id}/approve`, input)).data;
}

export async function assignTest(id: number | string, input: AssignmentInput): Promise<AssignmentOut> {
  return (await api.post<AssignmentOut>(`/api/tests/${id}/assignments`, input)).data;
}

export async function updateAssignment(
  testId: number | string,
  assignmentId: number,
  patch: AssignmentPatch,
): Promise<AssignmentOut> {
  return (await api.patch<AssignmentOut>(`/api/tests/${testId}/assignments/${assignmentId}`, patch)).data;
}

export async function uploadPrintedSheet(
  testId: number | string,
  input: { file: File; studentName: string; rollNo?: string; assignmentId?: number },
  onProgress?: (percent: number) => void,
): Promise<Submission> {
  return uploadTestSheet(testId, {
    ...input, studentName: input.studentName.trim(), rollNo: input.rollNo?.trim(), origin: "staff",
  }, onProgress);
}

export async function getTestSheets(testId: number | string): Promise<Submission[]> {
  return (await getSubmissions()).filter((row) => row.test_id === Number(testId));
}
