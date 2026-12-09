import "server-only";
import type { AuthIdentity } from "./types";

export const POC_INTERNAL_API_TOKEN_DEFAULT =
  "3ilens-poc-internal-api-token-change-before-deployment";

function internalToken(): string {
  const token = process.env.INTERNAL_API_TOKEN?.trim();
  if (token) return token;
  if (process.env.NODE_ENV === "production") {
    throw new Error("INTERNAL_API_TOKEN must be configured for production.");
  }
  return POC_INTERNAL_API_TOKEN_DEFAULT;
}

export function internalHeaders(identity: AuthIdentity): Record<string, string> {
  if (!identity.studentKey) throw new Error("Student identity is required.");
  return {
    "X-3iLens-Internal-Token": internalToken(),
    "X-3iLens-Student-Key": identity.studentKey,
    "X-3iLens-Student-Name": encodeURIComponent(identity.name),
    "X-3iLens-Student-Batch": String(identity.batchId),
    "X-3iLens-Student-Demo": identity.demo ? "1" : "0",
    ...(identity.email.includes("@") ? {
      "X-3iLens-Student-Email": encodeURIComponent(identity.email.trim().toLowerCase()),
    } : {}),
  };
}
