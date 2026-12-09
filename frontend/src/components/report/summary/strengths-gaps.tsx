"use client";

import { CircleCheck, TriangleAlert } from "lucide-react";
import type { Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtNumber, fmtPctValue, slug } from "../format";
import { openEvidence } from "../report-events";
import { SHOW_FOCUS_EVENT } from "./focus-list";
import { focusRing, numeric } from "./tokens";

const SHOWN = 3;

/** True when the result has focus data to split into strengths and gaps. */
export function hasStrengthsGaps(result: Result): boolean {
  const focus = result.focus_topics;
  return Boolean(focus && (focus.rows.length || (focus.keep_warm ?? []).length));
}

/** Scroll to a priority row (opening the full list first when it is folded away). */
function showRow(topic: string) {
  const anchor = `focus-${slug(topic)}`;
  window.dispatchEvent(new CustomEvent<string>(SHOW_FOCUS_EVENT, { detail: anchor }));
  openEvidence({ anchor, filter: null, fallback: "focus" });
}

/**
 * Strengths and gaps as two side-by-side boxes: green "Strength areas" (the areas already at the
 * target, which the server lists as "keep warm") and amber "Weakness areas" (the lowest-scoring areas
 * below the target, each a link to its priority row). At most three in each, then "and N more".
 */
export function StrengthsGaps({ result }: { result: Result }) {
  const focus = result.focus_topics;
  if (!focus) return null;
  const target = focus.target_pct ?? 85;
  const warm = focus.keep_warm ?? [];
  const strong = warm.slice(0, SHOWN);
  const strongMore = warm.length - strong.length + (focus.keep_warm_more ?? 0);
  const weakAll = [...focus.rows].sort((a, b) => a.mastery - b.mastery);
  const weak = weakAll.slice(0, SHOWN);
  const weakMore = weakAll.length - weak.length;
  const unit = focus.level === "chapter" ? "chapters" : "areas";
  return (
    <div className="@container space-y-2.5">
      <div className="grid grid-cols-1 gap-2.5 @[24rem]:grid-cols-2">
        <section
          aria-label="Strength areas"
          className={cn(
            "min-w-0 p-2.5",
            strong.length
              ? "rounded-control border border-ok-500/25 bg-ok-50/60 [print-color-adjust:exact]"
              : "self-start",
          )}
        >
          <h3 className="flex items-center gap-1.5 whitespace-nowrap text-xs font-bold text-ok-600">
            <CircleCheck className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
            Strength Areas
          </h3>
          {strong.length ? (
            <ul className="mt-1.5 space-y-1 text-dense">
              {strong.map((w) => (
                <li key={w.topic} className="flex min-w-0 items-baseline gap-1.5">
                  <span aria-hidden className="mt-1.5 size-1.5 shrink-0 self-start rounded-full bg-ok-500" />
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
          ) : (
            <p className="mt-1.5 text-dense text-fg-muted">None in this band yet.</p>
          )}
        </section>
        <section
          aria-label="Weakness areas"
          className={cn(
            "min-w-0 p-2.5",
            weak.length
              ? "rounded-control border border-warn-500/25 bg-warn-50/50 [print-color-adjust:exact]"
              : "self-start",
          )}
        >
          <h3 className="flex items-center gap-1.5 whitespace-nowrap text-xs font-bold text-warn-700">
            <TriangleAlert className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
            Weakness Areas
          </h3>
          {weak.length ? (
            <ul className="mt-1.5 space-y-1 text-dense">
              {weak.map((r) => (
                <li key={r.topic} className="flex min-w-0 items-center gap-1.5">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warn-500" />
                  <a
                    href={`#focus-${slug(r.topic)}`}
                    title={r.topic}
                    onClick={(e) => {
                      e.preventDefault();
                      showRow(r.topic);
                    }}
                    className={cn(
                      "flex min-h-11 min-w-0 flex-1 items-center rounded-tag font-semibold text-heading underline decoration-kpi-icon/45 underline-offset-2 hover:text-primary sm:min-h-0",
                      focusRing,
                    )}
                  >
                    <span className="line-clamp-2 print:line-clamp-none">{r.topic}</span>
                  </a>
                  <span className={cn(numeric, "shrink-0 whitespace-nowrap text-fg-muted")}>
                    ({fmtPctValue(r.mastery)})
                  </span>
                </li>
              ))}
              {weakMore > 0 ? <li className="pl-3 text-xs text-fg-muted">and {weakMore} more</li> : null}
            </ul>
          ) : (
            <p className="mt-1.5 text-dense text-fg-muted">None in this band.</p>
          )}
        </section>
      </div>
      <p className="text-xs text-fg-muted">
        Strengths: {unit} at {fmtNumber(target)}% or above; a short mixed set each week keeps them there. Weakness: the
        lowest below {fmtNumber(target)}%.
      </p>
    </div>
  );
}
