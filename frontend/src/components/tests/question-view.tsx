/* eslint-disable @next/next/no-img-element -- question images come from the API (another origin, arbitrary sizes); next/image adds nothing here. */

import { focusRing } from "@/components/ui";
import { apiUrl } from "@/lib/tests-api";
import type { MockQuestion } from "@/lib/types";
import { cn } from "@/lib/utils";
import { letter, optionSlots } from "./format";
import { MathText } from "./math-text";

/** The question was transcribed automatically (its text or options), so the printed copy is the reference. */
export function transcribed(q: MockQuestion): boolean {
  return q.ai_generated.includes("question_text") || q.ai_generated.includes("options");
}

/** True when the text alone cannot stand for the printed question (no stem text, or an option with no text and no figure). */
export function needsOriginal(q: MockQuestion): boolean {
  if (!q.question_text.trim()) return true;
  const slots: string[] = q.figure_slots;
  return optionSlots(q).some((text, i) => !text.trim() && !slots.includes(letter(i)));
}

/** Figures of an option (by letter) or of the stem, as images with their own alt text. */
export function Figures({
  q,
  slot,
  number,
  className,
}: {
  q: MockQuestion;
  slot: string;
  /** The question's number in the test, for the alt text. */
  number: number;
  className?: string;
}) {
  const figures = q.figure_urls.filter((_, i) => q.figure_slots[i] === slot);
  if (!figures.length) return null;
  const what = slot === "stem" ? `question ${number}` : `option ${slot} of question ${number}`;
  return (
    <span className={cn("flex flex-wrap gap-2", className)}>
      {figures.map((url, i) => (
        <img
          key={url}
          src={apiUrl(url)}
          alt={`Figure${figures.length > 1 ? ` ${i + 1}` : ""} for ${what}, as printed in ${q.source.title}`}
          loading="lazy"
          className="h-auto max-h-72 w-auto max-w-full"
        />
      ))}
    </span>
  );
}

/**
 * The question stem as text (maths through KaTeX) with its figures, then the printed question under
 * "View original". When the text cannot stand alone (no stem text, an option left untranscribed),
 * the printed question shows directly instead.
 */
export function QuestionStem({ q, number, className }: { q: MockQuestion; number: number; className?: string }) {
  const original = (
    <img
      src={apiUrl(q.image_url)}
      alt={`Question ${number} as printed in ${q.source.title}`}
      loading="lazy"
      className="h-auto w-full max-w-3xl rounded-tag border border-border-soft"
    />
  );
  const showOriginal = needsOriginal(q);
  return (
    <div className={cn("min-w-0 space-y-3", className)}>
      {q.question_text.trim() ? (
        <p className="max-w-3xl break-words text-base leading-relaxed text-fg">
          <MathText text={q.question_text} />
        </p>
      ) : null}
      <Figures q={q} slot="stem" number={number} />
      {showOriginal ? (
        <div className="space-y-1">
          {q.question_text.trim() ? (
            <p className="text-dense text-fg-muted">Part of this question was not transcribed. Read it as printed:</p>
          ) : null}
          {original}
        </div>
      ) : (
        <details className="group text-dense">
          <summary className={cn("min-h-11 w-fit max-w-full cursor-pointer rounded-tag py-2 font-medium text-primary hover:text-primary-hover sm:min-h-0 sm:py-1", focusRing)}>
            View original
            {transcribed(q) ? (
              <span className="font-normal text-fg-muted"> (the text above was transcribed automatically)</span>
            ) : null}
          </summary>
          <div className="mt-2">{original}</div>
        </details>
      )}
    </div>
  );
}
