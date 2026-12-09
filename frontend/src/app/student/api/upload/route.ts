import { apiSession, backendUrl, relay } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function POST(request: Request) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const form = await request.formData();
  form.set("student_name", session.name);
  form.set("origin", "student");
  form.set("batch_id", String(session.batchId));
  form.delete("roll_no");
  for (const field of ["student_key", "student_ref", "is_demo", "assignment_id"]) form.delete(field);
  return relay(fetch(backendUrl("/api/upload"), {
    method: "POST", headers: internalHeaders(session), body: form, cache: "no-store",
  }));
}
