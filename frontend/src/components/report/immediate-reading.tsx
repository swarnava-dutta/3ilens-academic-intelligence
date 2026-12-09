"use client";

import type { Priority, Result, TopicMastery } from "@/lib/types";
import { cn } from "@/lib/utils";
import { safeNumber } from "./format";
import { focusQuestion } from "./report-events";

/** Clickable "Q3" chip: scrolls to the question card and flashes it. */
export function QRefChip({ q, className }: { q: number; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => focusQuestion(q)}
      className={cn(
        "inline-flex cursor-pointer items-center rounded-tag border border-line-strong bg-surface px-1.5 py-0.5 text-xs font-medium tabular-nums text-accent-700 transition-colors duration-150 hover:border-accent-600 hover:bg-accent-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        className,
      )}
      title={`Go to question ${q}`}
    >
      Q{q}
    </button>
  );
}

/** Priorities in the qualitative (observed-gap) order the report leads with. */
export function observedPriorities(result: Result): Priority[] {
  return [...result.roi_recommendations].sort(
    (a, b) =>
      (a.qualitative_rank ?? 999) - (b.qualitative_rank ?? 999) ||
      safeNumber(a.mastery) - safeNumber(b.mastery) ||
      safeNumber(b.roi) - safeNumber(a.roi),
  );
}

export function topicRow(result: Result, topic: string): TopicMastery | undefined {
  return result.topic_mastery.find((t) => t.topic === topic);
}
