import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import type { Submission } from "./types";

/**
 * tailwind-merge told about the theme in globals.css, so `text-dense` is merged as a font size (not
 * dropped as a text colour next to `text-fg-muted`), `rounded-panel` / `shadow-overlay` replace other
 * radii and shadows, and `px-gutter` / `max-w-app` replace other paddings and widths. Colours need no
 * entry: any other `text-*`, `bg-*` or `border-*` name is read as a colour. Add new size, radius,
 * shadow, spacing or container tokens here too.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["hero", "figure", "title", "dense"],
      radius: ["tag", "control", "panel", "band"],
      shadow: ["panel", "overlay", "dialog"],
      spacing: ["gutter"],
      container: ["app", "reading"],
    },
    // The surface gradients in globals.css (`bg-rail`, `bg-panel` ...) are background images, so they
    // sit beside a `bg-<colour>` instead of replacing it.
    classGroups: {
      "bg-image": [
        { bg: ["app", "rail", "nav-active", "summary", "kpi", "tab-active", "panel", "panel-plan", "primary-gradient", "track", "track-lime", "avatar"] },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Why a HUMAN_REVIEW_REQUIRED sheet was held, for the review panel and the queue row:
 * "paper" = another paper / the wrong rubric, or another code / set of the paper (error_message is
 * the check's sentence); "confidence" = the sheet or a page below the OCR threshold; "no_answers" =
 * no rubric question has an answer although the pages read clearly (usually the wrong rubric);
 * "other" = another reason in error_message (a mostly blank sheet, or no questions to grade by chapter).
 */
export type ReviewHold = "paper" | "confidence" | "no_answers" | "other";

export function reviewHold(
  sub: Pick<Submission, "ocr_confidence" | "flagged_pages" | "error_message" | "review_reason">,
  threshold: number,
): ReviewHold {
  switch (sub.review_reason) {
    case "paper_mismatch":
    case "paper_reordered":
      return "paper";
    case "low_confidence":
    case "low_page_confidence":
      return "confidence";
    case "no_answers":
      return "no_answers";
    case "mostly_blank":
    case "questions_missing":
      return "other";
  }
  // Older API builds (no review_reason): read the stored sentence and numbers.
  const message = sub.error_message ?? "";
  if (/rubric/i.test(message) && /(paper|code|set|version|order)/i.test(message)) return "paper";
  const flagged = (sub.flagged_pages ?? []).length > 0;
  // Exactly 0 with no page below the threshold was the old default when no rubric question had an
  // answer (the mean of no answer confidences), not a low reading.
  if (!flagged && sub.ocr_confidence === 0) return "no_answers";
  const low = (sub.ocr_confidence !== null && sub.ocr_confidence < threshold) || flagged;
  return low || !message.trim() ? "confidence" : "other";
}

/** Tailwind text colour for a mastery percentage. */
export function masteryTone(mastery: number): "good" | "ok" | "weak" {
  if (mastery >= 75) return "good";
  if (mastery >= 50) return "ok";
  return "weak";
}
