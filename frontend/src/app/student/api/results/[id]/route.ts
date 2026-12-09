import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Report not found.", "not_found");
  return relay(fetch(backendUrl(`/api/me/results/${id}`), {
    headers: internalHeaders(session), cache: "no-store",
  }));
}
