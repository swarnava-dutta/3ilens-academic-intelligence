import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

/**
 * A saved test's questions without the key, for the signed-in student: only their own practice or a
 * test assigned to their batch (the backend checks the identity headers; 404 unknown_test otherwise).
 */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  return relay(fetch(backendUrl(`/api/tests/${id}`, { for: "student" }), { headers: internalHeaders(session), cache: "no-store" }));
}
