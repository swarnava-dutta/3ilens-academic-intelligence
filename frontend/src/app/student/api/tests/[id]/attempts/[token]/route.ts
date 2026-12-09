import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

function withoutSolutions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSolutions);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "solutions").map(([key, item]) => [key, withoutSolutions(item)]));
  }
  return value;
}

export async function PUT(request: Request, ctx: { params: Promise<{ id: string; token: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const { id: rawId, token } = await ctx.params;
  const id = testId(rawId);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  if (!token || token.length > 64) return apiError(422, "The attempt could not be identified.", "invalid_request");
  let answers: unknown;
  try {
    const input = await request.json();
    answers = input?.answers;
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) throw new Error();
  } catch {
    return apiError(422, "The answers could not be read. Try again.", "invalid_request");
  }
  const response = await relay(fetch(backendUrl(`/api/tests/${id}/attempts/${encodeURIComponent(token)}`), {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...internalHeaders(session) },
    body: JSON.stringify({ answers }),
    cache: "no-store",
  }));
  if (!response.ok) return Response.json(withoutSolutions(await response.json()), { status: response.status, headers: { "Cache-Control": "no-store" } });
  const { status, saved_at, deadline_at } = await response.json();
  return Response.json({ status, saved_at, deadline_at }, { headers: { "Cache-Control": "no-store" } });
}
