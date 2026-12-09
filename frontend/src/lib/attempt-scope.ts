import type { OutcomeCounts } from "./types";

export const PARTIAL_ATTEMPT_SHARE = 0.5;

export function isPartialAttempt(answered: number, scorable: number): boolean {
  return scorable >= 1 && answered < Math.ceil(PARTIAL_ATTEMPT_SHARE * scorable);
}

export function isPartialCounts(counts: OutcomeCounts): boolean {
  return isPartialAttempt(counts.attempted ?? 0, counts.total_questions - (counts.bonus ?? 0));
}

export function incompleteText(counts: OutcomeCounts): string {
  return `Incomplete attempt: ${counts.attempted ?? 0} of ${counts.total_questions - (counts.bonus ?? 0)} answered`;
}
