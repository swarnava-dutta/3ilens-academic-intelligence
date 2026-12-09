import { homeForRole } from "./redirects";
import type { AuthIdentity, DemoAccountId } from "./types";

/**
 * The API's student key for a name without a roll number (backend hashing.student_ref_for): a slug of
 * the name, "Aarav  Sharma" -> "aarav-sharma". Online attempts and uploads are filed under it, so a
 * signed-up student's session must carry the same key to find them.
 */
export function studentRefFor(name: string): string {
  const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  return (slug || "student").slice(0, 160);
}

export const SESSION_COOKIE_NAME = "3ilens_session";
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;
export const POC_SESSION_SECRET_DEFAULT =
  "3ilens-poc-only-public-development-session-secret-change-before-deployment";

export interface SessionClaims {
  sub: string;
  iat: number;
  exp: number;
  identity?: AuthIdentity;
}

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret?.trim()) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be configured for production demo auth.");
  }
  return POC_SESSION_SECRET_DEFAULT;
}

async function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(sessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid base64url.");
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
  if (encode(bytes) !== value) throw new Error("Noncanonical base64url.");
  return bytes;
}

export function isDemoAccountId(value: string): value is DemoAccountId {
  return value === "student" || value === "faculty" || value === "admin";
}

function signupIdentity(value: unknown, sub: string): AuthIdentity | null {
  if (!value || typeof value !== "object") return null;
  const identity = value as AuthIdentity;
  if (
    !/^signup:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(sub) ||
    identity.id !== sub ||
    (identity.role !== "student" && identity.role !== "admin") ||
    typeof identity.name !== "string" || !identity.name.trim() || identity.name.length > 120 ||
    typeof identity.email !== "string" || !identity.email.trim() || identity.email.length > 160 ||
    typeof identity.institutionLabel !== "string" || !identity.institutionLabel.trim() ||
    identity.institutionLabel.length > 120 ||
    identity.institutionId !== 1 ||
    identity.batchId !== 1 ||
    identity.studentKey !== (identity.role === "student" ? studentRefFor(identity.name) : null) ||
    identity.demo !== false || identity.exam !== "NEET" ||
    !Number.isInteger(identity.examYear) || identity.examYear < 2026 || identity.examYear > 2035
  ) return null;
  return {
    id: sub,
    role: identity.role,
    name: identity.name,
    email: identity.email,
    roleLabel: identity.role === "student" ? "Student" : "Institute owner",
    institutionId: 1,
    institutionLabel: identity.institutionLabel,
    batchId: identity.batchId,
    batchLabel: "NEET-A",
    studentKey: identity.studentKey,
    demo: false,
    exam: "NEET",
    examYear: identity.examYear,
    home: homeForRole(identity.role),
  };
}

export async function signSessionToken(
  subject: DemoAccountId | AuthIdentity,
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  const claims: SessionClaims = {
    sub: typeof subject === "string" ? subject : subject.id,
    iat,
    exp: iat + SESSION_MAX_AGE_SECONDS,
  };
  if (typeof subject !== "string") {
    const identity = signupIdentity(subject, claims.sub);
    if (!identity) throw new Error("Invalid demo sign-up identity.");
    claims.identity = identity;
  } else if (!isDemoAccountId(subject)) {
    throw new Error("Unknown demo account.");
  }
  const payload = encode(new TextEncoder().encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign(
    "HMAC", await hmacKey(), new TextEncoder().encode(payload),
  );
  const token = `${payload}.${encode(new Uint8Array(signature))}`;
  if (token.length > 3500) throw new Error("Demo identity exceeds the cookie limit.");
  return token;
}

/** No Node-specific APIs or Next request APIs; safe for interception runtimes. */
export async function verifySessionToken(token: string): Promise<SessionClaims | null> {
  const key = await hmacKey();
  if (typeof token !== "string" || token.length > 3500) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || parts[1].length !== 43) return null;
  try {
    const valid = await crypto.subtle.verify(
      "HMAC", key, decode(parts[1]), new TextEncoder().encode(parts[0]),
    );
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decode(parts[0]))) as SessionClaims;
    const now = Math.floor(Date.now() / 1000);
    if (
      !claims || typeof claims.sub !== "string" ||
      !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
      claims.iat > now || claims.exp <= now || claims.exp <= claims.iat ||
      claims.exp - claims.iat > SESSION_MAX_AGE_SECONDS
    ) return null;
    if (isDemoAccountId(claims.sub)) {
      return claims.identity === undefined
        ? { sub: claims.sub, iat: claims.iat, exp: claims.exp }
        : null;
    }
    const identity = signupIdentity(claims.identity, claims.sub);
    return identity ? { sub: claims.sub, iat: claims.iat, exp: claims.exp, identity } : null;
  } catch {
    return null;
  }
}
