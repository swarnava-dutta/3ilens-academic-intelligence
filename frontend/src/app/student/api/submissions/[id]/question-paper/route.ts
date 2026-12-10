import { apiError, apiSession, backendUrl, relay, testId } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const id = testId((await ctx.params).id);
  if (!id) return apiError(404, "Report not found.", "not_found");
  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    file = null;
  }
  if (!(file instanceof File)) return apiError(422, "Choose the question paper file.", "invalid_request");
  const form = new FormData();
  form.set("file", file);
  return relay(fetch(backendUrl(`/api/me/submissions/${id}/question-paper`), {
    method: "POST", headers: internalHeaders(session), body: form, cache: "no-store",
  }));
}
