import axios from "axios";
import type { AttemptSave, AttemptSaveInput, AttemptStart, AttemptStartInput, TestOut } from "./types";

const site = axios.create({ timeout: 60_000 });
const attemptUrl = (id: number | string) => `/student/api/tests/${encodeURIComponent(String(id))}/attempts`;

/** A test's questions (no key) for the signed-in student: their own practice or a test assigned to their batch. */
export async function getMyTest(id: number | string): Promise<TestOut> {
  return (await site.get<TestOut>(`/student/api/tests/${encodeURIComponent(String(id))}`)).data;
}

/** The student's attempt in progress at this test (from any device), or null; nothing is started. */
export async function getActiveAttempt(id: number | string, assignmentId: number | null): Promise<AttemptStart | null> {
  const params = assignmentId !== null ? { assignment_id: assignmentId } : {};
  return (await site.get<AttemptStart | null>(`${attemptUrl(id)}/active`, { params })).data ?? null;
}

export async function startAttempt(id: number | string, input: AttemptStartInput): Promise<AttemptStart> {
  return (await site.post<AttemptStart>(`${attemptUrl(id)}/start`, input)).data;
}

export async function saveAttempt(id: number | string, token: string, input: AttemptSaveInput, keepalive = false): Promise<AttemptSave> {
  const url = `${attemptUrl(id)}/${encodeURIComponent(token)}`;
  if (!keepalive) return (await site.put<AttemptSave>(url, input)).data;
  const response = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), keepalive: true });
  if (!response.ok) throw new Error("Your answers have not reached the server. They are kept on this device.");
  return response.json();
}

export function studentPaperPdfUrl(id: number | string): string {
  return `/student/api/tests/${encodeURIComponent(String(id))}/paper.pdf`;
}

export async function downloadPaper(id: number | string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(studentPaperPdfUrl(id), { cache: "no-store" });
  } catch {
    throw new Error("The paper could not be downloaded. Check your connection and try again.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : "The paper could not be downloaded. Try again.");
  }
  if (!response.headers.get("content-type")?.includes("application/pdf")) throw new Error("The server did not return a PDF. Try again.");
  const disposition = response.headers.get("content-disposition") ?? "";
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="([^"]+)"|filename=([^;]+)/i.exec(disposition);
  let filename = plain?.[1] ?? plain?.[2]?.trim() ?? `test-${id}.pdf`;
  if (encoded) {
    try { filename = decodeURIComponent(encoded); } catch { /* Keep the plain file name. */ }
  }
  filename = filename.split(/[\\/]/).pop() || `test-${id}.pdf`;
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
