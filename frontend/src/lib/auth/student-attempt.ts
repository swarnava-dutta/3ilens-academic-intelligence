import "server-only";

import { apiError, backendUrl, relay } from "./api-guard";
import { internalHeaders } from "./internal";
import type { AuthSession } from "./types";

/** Preserve the assignment supplied by the page; only owned practice can omit it. */
export async function studentAttemptAssignment(value: unknown, id: string, session: AuthSession): Promise<number | null | Response> {
  if (value !== undefined && value !== null) {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0
      ? value
      : apiError(422, "Choose a valid assignment before starting or submitting this test.", "invalid_request");
  }
  const response = await relay(fetch(backendUrl("/api/tests", { origin: "student", student_key: session.studentKey ?? "" }), {
    headers: internalHeaders(session), cache: "no-store",
  }));
  if (!response.ok) return response;
  const tests: unknown = await response.json();
  const owned = Array.isArray(tests) && tests.some((test) => test.id === Number(id)
    && test.origin === "student" && test.student_key === session.studentKey);
  return owned ? null : apiError(403, "Open this test through an assignment for your batch.", "not_eligible");
}
