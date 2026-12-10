import "server-only";

import { studentRefFor, verifySessionToken } from "./token";
import type { AuthIdentity, AuthSession, DemoAccount } from "./types";

const common = {
  institutionId: 1,
  institutionLabel: "Demo coaching institute",
  exam: "NEET",
  examYear: 2027,
};

/**
 * Linked to rows that exist in the local database (checked against GET /api/students, /api/filters and
 * /api/health on 9 December 2026): institution 1 (its placeholder name stays hidden), batch 1 "NEET-A"
 * with its lead "Dr. A. Rao (demo)", and the student "AIPMT 2016 sample student" (report 3). Batch 1
 * holds every graded sheet, so each account opens on real data.
 *
 * The Docker release starts from an empty database that scripts/seed_demo_institute.py fills with synthetic
 * students, batch 1 included. DEMO_STUDENT_NAME (for example "Aditi Demo 01") signs the student account in as
 * one of them instead.
 */
const releaseStudent = process.env.DEMO_STUDENT_NAME?.trim() || null;
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    ...common,
    id: "student",
    email: "student@3ilens.test",
    password: "demo-student",
    role: "student",
    name: releaseStudent ?? "AIPMT 2016 sample student",
    roleLabel: "Student",
    batchId: 1,
    batchLabel: "NEET-A",
    studentKey: releaseStudent ? studentRefFor(releaseStudent) : "aipmt-2016-sample-student",
    demo: releaseStudent !== null,
    home: "/student",
  },
  {
    ...common,
    id: "faculty",
    email: "faculty@3ilens.test",
    password: "demo-faculty",
    role: "faculty",
    name: "Dr. A. Rao (demo)",
    roleLabel: "Faculty",
    batchId: 1,
    batchLabel: "NEET-A",
    studentKey: null,
    demo: false,
    home: "/faculty",
  },
  {
    ...common,
    id: "admin",
    email: "admin@3ilens.test",
    password: "demo-admin",
    role: "admin",
    name: "Institute owner (demo)",
    roleLabel: "Institute owner",
    batchId: 1,
    batchLabel: "NEET-A",
    studentKey: null,
    demo: false,
    home: "/institute",
  },
];

export function getDemoAccount(id: string): DemoAccount | null {
  return DEMO_ACCOUNTS.find((account) => account.id === id) ?? null;
}

export function getDemoIdentity(id: string): AuthIdentity | null {
  const account = getDemoAccount(id);
  if (!account) return null;
  const identity = { ...account } as DemoAccount & { password?: string };
  const { password: _password, ...publicIdentity } = identity;
  void _password;
  return publicIdentity;
}

export async function authenticateDemoAccount(
  email: string,
  password: string,
): Promise<AuthIdentity | null> {
  const account = DEMO_ACCOUNTS.find((item) => item.email === email.trim().toLowerCase());
  const encoder = new TextEncoder();
  const [typed, stored] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(password)),
    crypto.subtle.digest("SHA-256", encoder.encode(account?.password ?? "unknown-demo-account")),
  ]);
  const left = new Uint8Array(typed);
  const right = new Uint8Array(stored);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return account && difference === 0 ? getDemoIdentity(account.id) : null;
}

/** Interception can read a request cookie directly without importing next/headers. */
export async function resolveSessionToken(token: string | undefined): Promise<AuthSession | null> {
  if (!token) return null;
  const claims = await verifySessionToken(token);
  if (!claims) return null;
  const identity = claims.identity ?? getDemoIdentity(claims.sub);
  return identity ? { ...identity, issuedAt: claims.iat, expiresAt: claims.exp } : null;
}
