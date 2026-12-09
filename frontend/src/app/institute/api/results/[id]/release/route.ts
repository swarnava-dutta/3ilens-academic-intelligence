import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["faculty", "admin"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Report not found.", "not_found");
  let input: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid body");
    input = parsed as Record<string, unknown>;
    if (input.note != null && (typeof input.note !== "string" || input.note.length > 1000)) throw new Error("invalid note");
    if (input.confirmations != null && (!Array.isArray(input.confirmations) ||
      input.confirmations.some((value) => !["key_checked", "hard_to_read_checked", "incomplete_attempt_ok"].includes(String(value))))) {
      throw new Error("invalid confirmations");
    }
  } catch {
    return apiError(422, "The review could not be read. Check the note and confirmations.", "invalid_request");
  }
  return relay(fetch(backendUrl(`/api/results/${id}/release`), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reviewer_name: session.name, note: input.note ?? null, confirmations: input.confirmations ?? [] }),
    cache: "no-store",
  }));
}
