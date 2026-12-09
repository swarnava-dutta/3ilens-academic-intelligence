import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";

/** GET /institute/api/tests/{id}: the saved test with its answer key and solutions, for staff only. */
export async function GET(_request: Request, ctx: RouteContext<"/institute/api/tests/[id]">) {
  const session = await apiSession(["faculty", "admin"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  return relay(fetch(backendUrl(`/api/tests/${id}`, { include_key: "true" }), { cache: "no-store" }));
}
