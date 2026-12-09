// Calls that a session gates (app/student/api and app/institute/api route handlers on this site): the
// answer keys and report release for staff, and online attempts bound to the signed-in student.
// Student reports and history use the same-origin calls in lib/me-api.ts.
import axios from "axios";
import { API_BASE_URL } from "./api";
import type { ReleaseGate, ReleaseInfo, ReleaseCheckId } from "./types";
import type { AttemptInput, AttemptOut, TestOut } from "./tests-api";

/** Same origin, so the HttpOnly session cookie goes with every request. */
const site = axios.create({ timeout: 60_000 });

export async function getReleaseGate(id: number | string): Promise<ReleaseGate> {
  return (await axios.get<ReleaseGate>(`${API_BASE_URL}/api/results/${encodeURIComponent(String(id))}/release-gate`, {
    timeout: 60_000,
  })).data;
}

export async function releaseAsStaff(
  id: number | string, input: { note?: string | null; confirmations?: ReleaseCheckId[] },
): Promise<ReleaseInfo> {
  return (await site.post<ReleaseInfo>(`/institute/api/results/${encodeURIComponent(String(id))}/release`, input)).data;
}

export async function revokeAsStaff(id: number | string, input: { note?: string | null }): Promise<ReleaseInfo> {
  return (await site.post<ReleaseInfo>(`/institute/api/results/${encodeURIComponent(String(id))}/revoke`, input)).data;
}

export type AttemptAudience = "student" | "staff";

/** The answer key PDF, for staff (opens with the session cookie; 401 or 403 otherwise). */
export function staffKeyPdfUrl(testId: number | string): string {
  return `/institute/api/tests/${encodeURIComponent(String(testId))}/key.pdf`;
}

/** A saved test with its answer key and solutions, for staff pages only. */
export async function getTestWithKey(testId: number | string): Promise<TestOut> {
  return (await site.get<TestOut>(`/institute/api/tests/${encodeURIComponent(String(testId))}`)).data;
}

/**
 * Submit an online attempt. A student's attempt is filed under the signed-in student's name (the
 * route ignores any name the page sends); staff trying a test keep the name they typed. Both return
 * the score with the key and solutions, which exist only once the attempt is recorded. Send the same
 * attempt_token on a retry so the first attempt is reused.
 */
export async function submitAttemptAs(
  audience: AttemptAudience,
  testId: number | string,
  input: AttemptInput,
): Promise<AttemptOut> {
  const area = audience === "student" ? "student" : "institute";
  return (await site.post<AttemptOut>(`/${area}/api/tests/${encodeURIComponent(String(testId))}/attempts`, input)).data;
}
