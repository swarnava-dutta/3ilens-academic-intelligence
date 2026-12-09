import { apiError, apiSession } from "@/lib/auth/api-guard";
import { DEMO_ACCOUNTS } from "@/lib/auth/accounts";
import { EMAIL_MAX, EMAIL_PATTERN, MAX_RECIPIENTS, normalizeEmail, type StudentLookup } from "@/lib/recipients";

export async function POST(request: Request) {
  const session = await apiSession(["faculty", "admin"]);
  if (session instanceof Response) return session;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(422, "Send an emails array of up to 100 email addresses.", "invalid_request");
  }
  const input = body && typeof body === "object" && "emails" in body ? body.emails : null;
  if (!Array.isArray(input) || input.length > MAX_RECIPIENTS || input.some((value: unknown) =>
    typeof value !== "string" || normalizeEmail(value).length > EMAIL_MAX || !EMAIL_PATTERN.test(normalizeEmail(value)))) {
    return apiError(422, "Send an emails array of up to 100 valid email addresses.", "invalid_request");
  }

  const emails = [...new Set((input as string[]).map(normalizeEmail))];
  const students: StudentLookup[] = emails.map((email) => {
    const account = DEMO_ACCOUNTS.find((item) => normalizeEmail(item.email) === email);
    return {
      email, known: Boolean(account), role: account?.role ?? null, name: account?.name ?? null,
      batch_id: account?.batchId ?? null, batch_label: account?.batchLabel ?? null,
    };
  });
  return Response.json({ students }, { headers: { "Cache-Control": "no-store" } });
}
