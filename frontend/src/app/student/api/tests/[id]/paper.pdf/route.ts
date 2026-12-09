import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

/**
 * The printable paper (never the key) for the signed-in student. The backend checks the student's
 * identity headers: their own practice, or a test assigned to their batch; a timed online assignment's
 * paper opens only once it can no longer be started (403 paper_online_only).
 */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  return relay(fetch(backendUrl(`/api/tests/${id}/paper.pdf`), { headers: internalHeaders(session), cache: "no-store" }));
}
