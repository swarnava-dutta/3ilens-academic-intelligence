import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";

/** GET /institute/api/tests/{id}/key.pdf: the printable answer key, for staff only. */
export async function GET(_request: Request, ctx: RouteContext<"/institute/api/tests/[id]/key.pdf">) {
  const session = await apiSession(["faculty", "admin"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  return relay(fetch(backendUrl(`/api/tests/${id}/key.pdf`), { cache: "no-store" }));
}
