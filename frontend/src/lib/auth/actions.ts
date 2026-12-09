"use server";

import { redirect } from "next/navigation";
import { authenticateDemoAccount, getDemoIdentity } from "./accounts";
import { decide } from "./gate";
import { homeForRole, safeNext } from "./redirects";
import { createSession, deleteSession } from "./session";
import { isDemoAccountId, studentRefFor } from "./token";
import type { AuthActionState, AuthIdentity } from "./types";

/**
 * Where a fresh sign-in goes: the requested page, mapped like src/proxy.ts maps it (old URLs, the
 * role's own area), or the role's home. A Server Action redirect renders its target directly without
 * passing through the proxy, so the mapping happens here too.
 */
function landing(next: unknown, identity: AuthIdentity): string {
  const target = safeNext(next) ?? identity.home;
  const decision = decide(target, identity);
  return decision.type === "redirect" ? decision.target : target;
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function signIn(
  _previous: AuthActionState,
  form: FormData,
): Promise<AuthActionState> {
  const email = text(form, "email").slice(0, 160);
  const password = form.get("password");
  if (!email || typeof password !== "string" || password.length > 256) {
    return { error: "Enter a demo email and password.", email };
  }
  const identity = await authenticateDemoAccount(email, password);
  if (!identity || !isDemoAccountId(identity.id)) {
    return { error: "The demo email or password is incorrect.", email };
  }
  await createSession(identity.id);
  redirect(landing(form.get("next"), identity));
}

/** Bind an account id and next value; the final FormData supports a form action. */
export async function signInAs(
  id: string,
  next?: string,
  form?: FormData,
): Promise<void> {
  if (!isDemoAccountId(id)) throw new Error("Choose one of the three demo accounts.");
  const identity = getDemoIdentity(id);
  if (!identity) throw new Error("Unknown demo account.");
  await createSession(id);
  redirect(landing(next ?? form?.get("next"), identity));
}

export async function signOut(): Promise<void> {
  await deleteSession();
  redirect("/login");
}

export async function signUp(
  _previous: AuthActionState,
  form: FormData,
): Promise<AuthActionState> {
  const email = text(form, "email");
  const mobile = text(form, "mobile");
  const name = text(form, "name");
  const area = text(form, "area");
  const institutionName = text(form, "institutionName");
  const city = text(form, "city");
  const exam = text(form, "exam") || "NEET";
  const yearText = text(form, "year") || "2027";
  const year = Number(yearText);
  const error = (message: string): AuthActionState => ({ error: message, email: email.slice(0, 160) });
  if (area !== "student" && area !== "institute") return error("Choose student or institute.");
  if (!name || name.length > 120) return error("Enter a name of up to 120 characters.");
  if (
    (email && (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) ||
    (!email && !/^\+?[0-9 ()-]{7,24}$/.test(mobile))
  ) return error("Enter an email address or mobile number.");
  if (exam !== "NEET") return error("Only NEET is available in this demo.");
  if (!/^\d{4}$/.test(yearText) || !Number.isInteger(year) || year < 2026 || year > 2035) {
    return error("Choose an exam year between 2026 and 2035.");
  }
  if (area === "institute" && (!institutionName || institutionName.length > 120 || !city || city.length > 120)) {
    return error("Enter an institute name and city, each up to 120 characters.");
  }
  const role = area === "student" ? "student" : "admin";
  const id = `signup:${crypto.randomUUID()}`;
  const identity: AuthIdentity = {
    id,
    role,
    name,
    email: email || mobile,
    roleLabel: role === "student" ? "Student" : "Institute owner",
    institutionId: 1,
    institutionLabel: area === "institute" ? institutionName : "Demo coaching institute",
    batchId: 1,
    batchLabel: "NEET-A",
    // The key the API files this student's online tests and uploads under (a slug of the name). `demo`
    // matches the API's is_demo flag, which marks generated sample sheets, not demo accounts.
    studentKey: role === "student" ? studentRefFor(name) : null,
    demo: false,
    exam,
    examYear: year,
    home: homeForRole(role),
  };
  await createSession(identity);
  redirect(landing(form.get("next"), identity));
}
