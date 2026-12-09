import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";
import { studentAttemptAssignment } from "@/lib/auth/student-attempt";

function withoutSolutions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSolutions);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "solutions").map(([key, item]) => [key, withoutSolutions(item)]));
  }
  return value;
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  let input: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    input = parsed as Record<string, unknown>;
  } catch {
    return apiError(422, "The start request could not be read. Try again.", "invalid_request");
  }
  if (typeof input.attempt_token !== "string" || !input.attempt_token.trim() || input.attempt_token.length > 64) {
    return apiError(422, "The attempt could not be identified. Reload the test and try again.", "invalid_request");
  }
  const assignment = await studentAttemptAssignment(input.assignment_id, id, session);
  if (assignment instanceof Response) return assignment;
  const response = await relay(fetch(backendUrl(`/api/tests/${id}/attempts/start`), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...internalHeaders(session) },
    body: JSON.stringify({
      assignment_id: assignment,
      student_name: session.name,
      attempt_token: input.attempt_token.trim(),
    }),
    cache: "no-store",
  }));
  if (!response.ok) return Response.json(withoutSolutions(await response.json()), { status: response.status, headers: { "Cache-Control": "no-store" } });
  const data = await response.json();
  const { attempt_token, status, started_at, deadline_at, duration_min, answers, attempts_used, max_attempts, saved_at } = data;
  return Response.json(withoutSolutions({ attempt_token, status, started_at, deadline_at, duration_min, answers, attempts_used, max_attempts, saved_at }), { headers: { "Cache-Control": "no-store" } });
}
