"use client";

import type { Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtNumber, fmtPctValue } from "../format";
import { numeric } from "./tokens";

const SHOWN = 3;

/** True when some areas are already at the target. */
export function hasStrengths(result: Result): boolean {
  return (result.focus_topics?.keep_warm ?? []).length > 0;
}

/**
 * The areas already at the target (the server lists them as "keep warm"), at most three, then
 * "and N more". The areas below the target are the priority panel's rows, so they are not repeated here.
 */
export function Strengths({ result }: { result: Result }) {
  const focus = result.focus_topics;
  if (!focus) return null;
  const target = focus.target_pct ?? 85;
  const warm = focus.keep_warm ?? [];
  const strong = warm.slice(0, SHOWN);
  const strongMore = warm.length - strong.length + (focus.keep_warm_more ?? 0);
  const unit = focus.level === "chapter" ? "Chapters" : "Areas";
  return (
    <div className="space-y-2.5">
      <ul className="space-y-1 text-dense">
        {strong.map((w) => (
          <li key={w.topic} className="flex min-w-0 items-baseline gap-1.5">
            <span aria-hidden className="mt-1.5 size-1.5 shrink-0 self-start rounded-full bg-ok-500 [print-color-adjust:exact]" />
            <span title={w.topic} className="line-clamp-2 min-w-0 flex-1 font-semibold text-heading print:line-clamp-none">
              {w.topic}
            </span>
            <span className={cn(numeric, "shrink-0 whitespace-nowrap font-normal text-fg-muted")}>
              ({fmtPctValue(w.mastery)})
            </span>
          </li>
        ))}
        {strongMore > 0 ? <li className="pl-3 text-xs text-fg-muted">and {strongMore} more</li> : null}
      </ul>
      <p className="text-xs text-fg-muted">
        {unit} at {fmtNumber(target)}% or above; a short mixed set each week keeps them there.
      </p>
    </div>
  );
}
