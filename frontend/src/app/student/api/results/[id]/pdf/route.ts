import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  const rawVersion = new URL(request.url).searchParams.get("version");
  const version = rawVersion === null ? null : testId(rawVersion);
  if (!id || (rawVersion !== null && (!version || Number(version) < 1))) {
    return apiError(404, "Report not found.", "not_found");
  }
  return relay(fetch(backendUrl(`/api/me/results/${id}/pdf`, version ? { version } : undefined), {
    headers: internalHeaders(session), cache: "no-store",
  }));
}
