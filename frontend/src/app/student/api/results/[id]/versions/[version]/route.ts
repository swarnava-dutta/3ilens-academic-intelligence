import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string; version: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const params = await ctx.params;
  const id = testId(params.id);
  const version = testId(params.version);
  if (!id || !version || Number(version) < 1) return apiError(404, "Report not found.", "not_found");
  return relay(fetch(backendUrl(`/api/me/results/${id}/versions/${version}`), {
    headers: internalHeaders(session), cache: "no-store",
  }));
}
