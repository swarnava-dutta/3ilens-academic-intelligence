import axios from "axios";
import { API_BASE_URL } from "./api";
import type { LanguageHint, SelfReportInput, Submission } from "./types";

const api = axios.create({ baseURL: API_BASE_URL, timeout: 120_000 });

export async function uploadTestSheet(
  testId: number | string,
  input: {
    file: File;
    selfReport?: SelfReportInput;
    languageHints?: LanguageHint[];
  } & ({ origin: "student" } | { origin: "staff"; studentName: string; rollNo?: string; assignmentId?: number; batchId?: number }),
  onProgress?: (percent: number) => void,
): Promise<Submission> {
  const form = new FormData();
  form.append("file", input.file);
  if (input.origin === "staff") {
    form.append("student_name", input.studentName);
    form.append("origin", input.origin);
    if (input.rollNo) form.append("roll_no", input.rollNo);
    if (input.assignmentId !== undefined) form.append("assignment_id", String(input.assignmentId));
    if (input.batchId !== undefined) form.append("batch_id", String(input.batchId));
  }
  if (input.languageHints?.length) form.append("language_hints", input.languageHints.join(","));
  for (const [key, value] of Object.entries(input.selfReport ?? {})) {
    if (value !== null && value !== undefined && value !== "") form.append(key, value);
  }
  const client = input.origin === "student" ? axios : api;
  const url = input.origin === "student" ? `/student/api/tests/${testId}/sheets` : `/api/tests/${testId}/sheets`;
  return (await client.post<Submission>(url, form, {
    timeout: 120_000,
    onUploadProgress: (event) => {
      if (event.total) onProgress?.(Math.round((event.loaded / event.total) * 100));
    },
  })).data;
}

export async function saveSelfReport(id: number, input: SelfReportInput): Promise<Submission> {
  return (await axios.put<Submission>(`/student/api/submissions/${id}/self-report`, input, { timeout: 30_000 })).data;
}
