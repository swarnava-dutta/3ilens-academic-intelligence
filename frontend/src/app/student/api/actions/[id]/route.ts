import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function PATCH(request: Request, ctx: RouteContext<"/student/api/actions/[id]">) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Action not found.", "unknown_action");
  return relay(fetch(backendUrl(`/api/actions/${id}`), {
    method: "PATCH", headers: { "Content-Type": "application/json", ...internalHeaders(session) },
    body: await request.text(), cache: "no-store",
  }));
}
