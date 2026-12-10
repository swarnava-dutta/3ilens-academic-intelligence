import type { Tone } from "@/components/ui";
import type { StrategyMode } from "@/lib/types";

/** "2 May 2027" from an ISO date (YYYY-MM-DD), read as a calendar day. */
export function formatDay(iso: string | null | undefined): string {
  if (!iso) return "Not set";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** A sign-in held as an email address or, after the demo sign-up, a mobile number. */
export function contactLabel(contact: string): string {
  return contact.includes("@") ? "Email" : "Mobile number";
}

/** The study-plan mode a batch's exam date puts it in (the same bands Cohort shows). */
export const STRATEGY_LABEL: Record<StrategyMode, string> = {
  broad: "Broad (90+ days)",
  focused: "Focused (30-89 days)",
  revision: "Revision (7-29 days)",
  consolidation: "Consolidation (0-6 days)",
};

/** Pill colour of each mode: calmer with more time left, warmer as the exam gets close. */
export const STRATEGY_TONE: Record<StrategyMode, Tone> = {
  broad: "info",
  focused: "ok",
  revision: "warn",
  consolidation: "bad",
};

/** The institute's plan in this demo (no contract data yet); Settings and Governance & renewal show it. */
export const PLAN_STATUS = { stage: "Pre-MVP demo", commercial: "No contract or payment recorded" } as const;
