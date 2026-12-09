import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";
import { studentAttemptAssignment } from "@/lib/auth/student-attempt";

function text(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null;
}

function withoutSolutions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSolutions);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "solutions").map(([key, item]) => [key, withoutSolutions(item)]));
  }
  return value;
}

/**
 * POST /student/api/tests/{id}/attempts: a signed-in student's online attempt. The attempt is filed
 * under the session's name (whatever the page sends), so it joins that student's history. The answer
 * key comes back only with the recorded attempt. Solutions are removed from the student response.
 * attempt_token makes a retried submit reuse the first attempt.
 */
export async function POST(request: Request, ctx: RouteContext<"/student/api/tests/[id]/attempts">) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  let input: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    input = parsed as Record<string, unknown>;
  } catch {
    return apiError(422, "The answers could not be read. Try again.", "invalid_request");
  }
  const assignment = await studentAttemptAssignment(input.assignment_id, id, session);
  if (assignment instanceof Response) return assignment;
  const action = input.action_id;
  const payload = {
    assignment_id: assignment,
    action_id: typeof action === "number" && Number.isSafeInteger(action) && action > 0 ? action : null,
    student_name: session.name,
    roll_no: null,
    answers: input.answers && typeof input.answers === "object" && !Array.isArray(input.answers) ? input.answers : {},
    started_at: text(input.started_at, 40),
    attempt_token: text(input.attempt_token, 64),
  };
  const response = await relay(
    fetch(backendUrl(`/api/tests/${id}/attempts`, { include_key: "true" }), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...internalHeaders(session) },
      body: JSON.stringify(payload),
      cache: "no-store",
    }),
  );
  if (!response.headers.get("content-type")?.includes("json")) return response;
  return Response.json(withoutSolutions(await response.json()), { status: response.status, headers: { "Cache-Control": "no-store" } });
}
