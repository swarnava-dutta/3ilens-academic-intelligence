import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Report not found.", "not_found");
  let shared: boolean;
  try {
    const input: unknown = await request.json();
    if (!input || typeof input !== "object" || !("shared" in input) || typeof input.shared !== "boolean") {
      throw new Error("invalid share");
    }
    shared = input.shared;
  } catch {
    return apiError(422, "Choose whether to share this practice report.", "invalid_request");
  }
  return relay(fetch(backendUrl(`/api/me/submissions/${id}/share`), {
    method: "POST", headers: { ...internalHeaders(session), "Content-Type": "application/json" },
    body: JSON.stringify({ shared }), cache: "no-store",
  }));
}
