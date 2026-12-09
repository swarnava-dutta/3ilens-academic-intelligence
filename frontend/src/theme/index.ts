/**
 * Hex copies of theme values, for the few places that cannot read a CSS variable: the viewport's
 * `themeColor` (a <meta> tag), and colours baked into exported images or canvas drawing. Everything
 * else uses the Tailwind classes or `var(--color-...)` from the theme in src/app/globals.css, which
 * is the source. backend/tests/test_theme_tokens.py fails when a value here drifts from it, so add a
 * key here only with the same name and hex as its `--color-<name>` in globals.css.
 */
export const palette = {
  "ink-900": "#052b4b",
  "ink-800": "#00466e",
  ink: "#10243e",
  muted: "#516a7e",
  "on-ink-muted": "#c5dcea",
  "ring-on-ink": "#7fe3f0",
  highlight: "#08b5cd",
  lime: "#c5f35a",
  mint: "#5de1a2",
  "logo-tagline": "#e2f2ff",
  canvas: "#eff7fb",
  surface: "#ffffff",
  sunken: "#eaf5fa",
  line: "#d3e0e8",
  "line-soft": "#e1e9ee",
  "line-strong": "#7d93a3",
  "table-head": "#e1eef5",
  "table-head-foreground": "#152c41",
  "panel-border": "#cedce4",
  "panel-warn": "#fff7f4",
  "panel-warn-border": "#f0d9d2",
  "panel-info": "#eef9fc",
  "kpi-icon": "#087f9d",
  tab: "#eaf5fa",
  "tab-border": "#d6e4eb",
  "tab-underline": "#13c5db",
  "dialog-head": "#eaf7fc",
  toast: "#063b5a",
  "notice-info": "#119bb8",
  "notice-warn": "#dba34d",
  "profile-border": "#48718b",
  "target-border": "#5685a1",
  "accent-50": "#e9f7fd",
  "accent-500": "#0877a9",
  "accent-600": "#0875b7",
  "accent-700": "#045b91",
  "accent-800": "#03466e",
  "ok-50": "#ddf5df",
  "ok-500": "#199d52",
  "ok-600": "#176b31",
  "warn-50": "#fff1ca",
  "warn-500": "#b27a11",
  "warn-700": "#94610d",
  "bad-50": "#ffe5df",
  "bad-600": "#c83c3c",
  "bad-700": "#a63131",
  "ok-on-ink": "#8fe3a5",
  "warn-on-ink": "#ffd36b",
  "bad-on-ink": "#ffb0a3",
  "answer-right": "#25b09b",
  "answer-wrong": "#ef9d72",
  "answer-blank": "#a6a0d9",
  "series-1": "#398de4",
  "series-2": "#22b5ad",
  "series-3": "#6cc84e",
  "series-4": "#ffca25",
  "series-context": "#a6a0d9",
  "seq-1": "#e1eef5",
  "seq-2": "#b9dcef",
  "seq-3": "#7fc0e3",
  "seq-4": "#2b8fcf",
  "seq-5": "#0b5f93",
  "band-1": "#eaf5fa",
  "band-2": "#e1eef5",
  "band-3": "#d3e0e8",
  "band-4": "#b9dcef",
  ring: "#0b8fb0",
} as const;

export type PaletteName = keyof typeof palette;

/** Phone browsers tint their toolbar with this (viewport.themeColor): the navy of the top bars. */
export const themeColor = palette["ink-900"];

/** Subject series in their fixed order (Physics, Chemistry, Botany or Biology, Zoology). */
export const series = [palette["series-1"], palette["series-2"], palette["series-3"], palette["series-4"]] as const;

/** Batch average, previous test, "Other". */
export const seriesContext = palette["series-context"];

/** Heat-strip ramp, light to dark; text on the last two steps is white. */
export const sequential = [
  palette["seq-1"],
  palette["seq-2"],
  palette["seq-3"],
  palette["seq-4"],
  palette["seq-5"],
] as const;

/** Wrong answers: bad-600 with bad-700 stripes, so they never rely on colour alone. */
export const wrongHatch = `repeating-linear-gradient(135deg, ${palette["bad-600"]} 0 3px, ${palette["bad-700"]} 3px 6px)`;
