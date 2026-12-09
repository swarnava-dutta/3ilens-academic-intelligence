import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

/** The signed-in student's attempt in progress at this test (null when none), without starting one. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  const assignment = new URL(request.url).searchParams.get("assignment_id");
  const query: Record<string, string> = assignment && /^\d{1,9}$/.test(assignment) ? { assignment_id: assignment } : {};
  return relay(fetch(backendUrl(`/api/tests/${id}/attempts/active`, query), { headers: internalHeaders(session), cache: "no-store" }));
}
