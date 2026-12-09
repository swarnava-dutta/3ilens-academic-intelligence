// Visual tokens of the report. COLOR mirrors the colour tokens in globals.css for inline styles: the
// answer-outcome colours (right teal-green, wrong orange with a hatch, blank lavender as a light tint
// with an edge), warn for targets and highlights. Ink text sits on every outcome fill (4.5:1 or more).
// Kept as literal class strings so Tailwind sees them.

export const COLOR = {
  /** Right answers (the answer-outcome "right"). The older name "navy" is kept for callers. */
  right: "var(--color-answer-right)",
  navy: "var(--color-answer-right)",
  /** Wrong answers (the answer-outcome "wrong"), always with a hatch. */
  wrong: "var(--color-answer-wrong)",
  /** Unattempted (the answer-outcome "blank"), drawn as a light tint with this edge. */
  blank: "var(--color-answer-blank)",
  /** A single measure series (series-1). */
  blue: "var(--color-series-1)",
  measure: "var(--color-series-1)",
  /** Target markers and highlights only (warn-500, fills). */
  amber: "var(--color-warn-500)",
  /** Warn text on white (warn-700, 6.3:1). */
  amberText: "var(--color-warn-700)",
  /** Red text and marks (bad-600). */
  red: "var(--color-bad-600)",
  /** Headline ink. */
  ink: "var(--color-heading)",
  /** Bonus questions (sequential step 2, with a star glyph; ink text on it). */
  bonus: "var(--color-seq-2)",
  /** Edge of a blank cell or swatch. */
  blankBorder: "var(--color-answer-blank)",
} as const;

/** Light fill of a blank (unattempted) answer. */
export const BLANK_FILL = "color-mix(in srgb, var(--color-answer-blank) 24%, var(--color-surface))";

/** Visible 3 px ring with a 2 px offset (light cyan on navy surfaces; see `focusRing` in components/ui). */
export const focusRing = "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** Panel surface. */
export const card = "rounded-panel border border-panel-border bg-panel";

/** Scores and table numbers: tabular figures (mono is only for ids and hashes). */
export const numeric = "tabular-nums";

/** Small text link / button in the primary colour. */
export const linkButton =
  "inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-tag sm:min-h-0 text-dense font-semibold text-primary underline decoration-kpi-icon/45 underline-offset-2 transition-colors duration-150 hover:text-primary-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** A link inside running text: same look as linkButton, with an invisible 44 px tap area instead of
 * a min-height, so the line it sits in keeps its spacing. */
export const linkInline =
  "relative cursor-pointer rounded-tag text-dense font-semibold text-primary underline decoration-kpi-icon/45 underline-offset-2 transition-colors duration-150 hover:text-primary-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']";

/** Section heading (h2) of the summary sections. */
export const sectionTitle = "text-base font-bold tracking-[-0.02em] text-heading";

/** Diagonal hatch for wrong answers (colour is never the only cue). */
export const WRONG_HATCH =
  "repeating-linear-gradient(135deg, var(--color-answer-wrong) 0 3px, color-mix(in srgb, var(--color-answer-wrong) 78%, var(--color-bad-600)) 3px 6px)";
