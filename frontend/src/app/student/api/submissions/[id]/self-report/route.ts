import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Report not found.", "not_found");
  let input: unknown;
  try {
    input = await request.json();
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid self-report");
  } catch {
    return apiError(422, "Enter valid self-reported times and conditions.", "invalid_request");
  }
  return relay(fetch(backendUrl(`/api/me/submissions/${id}/self-report`), {
    method: "PUT", headers: { ...internalHeaders(session), "Content-Type": "application/json" },
    body: JSON.stringify(input), cache: "no-store",
  }));
}
