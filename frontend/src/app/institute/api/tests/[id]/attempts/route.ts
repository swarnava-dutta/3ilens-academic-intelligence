import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";

/**
 * POST /institute/api/tests/{id}/attempts: staff trying a saved test online. The name typed on the page
 * is kept, and the graded attempt comes back with its key and solutions.
 */
export async function POST(request: Request, ctx: RouteContext<"/institute/api/tests/[id]/attempts">) {
  const session = await apiSession(["faculty", "admin"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  const body = await request.text();
  return relay(
    fetch(backendUrl(`/api/tests/${id}/attempts`, { include_key: "true", include_solutions: "true" }), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
    }),
  );
}
