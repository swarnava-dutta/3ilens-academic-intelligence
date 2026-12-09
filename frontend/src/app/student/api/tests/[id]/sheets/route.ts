import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function POST(request: Request, ctx: RouteContext<"/student/api/tests/[id]/sheets">) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Test not found.", "unknown_test");
  const form = await request.formData();
  form.set("student_name", session.name);
  form.set("origin", "student");
  form.set("batch_id", String(session.batchId));
  form.delete("roll_no");
  form.delete("assignment_id");
  for (const field of ["student_key", "student_ref", "is_demo"]) form.delete(field);
  return relay(fetch(backendUrl(`/api/tests/${id}/sheets`), {
    method: "POST", headers: internalHeaders(session), body: form, cache: "no-store",
  }));
}
