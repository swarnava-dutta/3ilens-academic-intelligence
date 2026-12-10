import { cn } from "@/lib/utils";

/**
 * Shared class strings for the approved theme. Kept as literal
 * strings so Tailwind sees every class. Components (`Button`, `Field`, `DataTable`, ...) are built on
 * these; hand-built markup can use them directly.
 */

/**
 * Visible 3 px ring with a 2 px offset. Its colour is var(--focus-ring) (`outline-focus`): primary on
 * light surfaces, light cyan inside a navy surface ([data-surface="ink"]), set in globals.css.
 */
export const focusRing = "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * Shape shared by every button. `inactive:` (globals.css) is the disabled look, for `disabled` and
 * `aria-disabled="true"` alike; a busy button keeps its colour. `interactive:` hover colours skip both.
 */
const btnShape =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control text-sm font-semibold " +
  "transition-colors duration-150 ease-out aria-busy:cursor-progress " +
  "inactive:cursor-not-allowed inactive:opacity-50 " +
  focusRing;

/** Heights: 44 px touch targets below 640 px, then 36 / 36 / 40 px. */
export const btnSize = {
  sm: "h-11 px-2.5 sm:h-9",
  md: "h-11 px-3 sm:h-9",
  lg: "h-11 px-4 sm:h-10",
} as const;

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger" | "link";
export type ButtonSize = keyof typeof btnSize;

/** Colours of each button variant (without the shape and size). */
export const btnTone: Record<ButtonVariant, string> = {
  primary: "border-0 bg-primary-gradient text-white interactive:hover:brightness-95 interactive:active:brightness-90",
  secondary: "border border-line bg-surface text-heading interactive:hover:border-kpi-icon/50 interactive:hover:brightness-95",
  quiet:
    "border-0 bg-transparent text-heading underline decoration-kpi-icon/45 underline-offset-2 interactive:hover:text-primary",
  danger: "border-0 bg-danger text-white interactive:hover:bg-danger-hover",
  link: "border-0 bg-transparent text-heading underline decoration-kpi-icon/45 underline-offset-2 interactive:hover:text-primary",
};

/**
 * Button classes for a variant and size (what `Button` and `LinkButton` render). Buttons are 36 px
 * tall (44 px below 640 px). One primary per screen; secondary (white, bordered) for the rest; quiet
 * for inline actions; danger only to confirm a destructive action.
 */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md"): string {
  // Merge the shape, size and tone while preserving caller overrides.
  return cn(btnShape, btnSize[size], btnTone[variant]);
}

export const btn = {
  primary: buttonClass("primary"),
  secondary: buttonClass("secondary"),
  quiet: buttonClass("quiet"),
  danger: buttonClass("danger"),
  link: buttonClass("link"),
} as const;

/** Square icon button (36 px, a 44 px touch target below 640 px); always give it an aria-label. */
export const iconBtn =
  "inline-grid size-11 shrink-0 place-items-center rounded-control border border-line bg-surface text-fg-muted transition-colors duration-150 ease-out " +
  "interactive:hover:border-kpi-icon/50 interactive:hover:bg-sunken interactive:hover:text-heading inactive:cursor-not-allowed inactive:opacity-50 sm:size-9 " +
  focusRing;

/** Text input and select: white, border-strong edge, primary border on focus, danger border when aria-invalid. */
export const field =
  "h-11 w-full min-w-0 rounded-control border border-line-strong bg-surface px-3 text-base text-fg sm:text-sm " +
  "placeholder:text-fg-placeholder transition-colors duration-150 ease-out sm:h-10 " +
  "focus:border-primary aria-invalid:border-danger " +
  "disabled:cursor-not-allowed disabled:bg-sunken disabled:text-fg-muted " +
  focusRing;

/** Visible field label (above the control) and helper text under it. */
export const label = "text-dense font-bold text-ink-800";
export const helper = "text-xs text-fg-muted";

/** Table header cell (sentence case; add text-right for numbers). */
export const th = "whitespace-nowrap bg-table-head px-2.5 py-2 text-left text-xs font-bold text-table-head-foreground";
/** Table cell: 13 px, tabular figures. */
export const td = "border-b border-line-soft px-2.5 py-2 align-middle text-dense text-fg tabular-nums first:font-semibold";
/** Table row: sunken hover, primary-soft when selected (aria-selected or data-selected). */
export const tr =
  "transition-colors duration-150 ease-out [&:last-child>*]:border-b-0 hover:bg-sunken " +
  "aria-selected:bg-primary-soft data-selected:bg-primary-soft";

/**
 * Equal-width tab buttons in one row from 640 px. Below it, one row that scrolls sideways (tabs keep
 * their natural width and grow to fill spare room); the padding keeps focus rings inside the scroller.
 */
export const tabList =
  "grid gap-2.5 max-sm:-m-1.5 max-sm:flex max-sm:snap-x max-sm:overflow-x-auto max-sm:p-1.5 max-sm:scroll-px-1.5 max-sm:*:flex-[1_0_auto] max-sm:*:snap-start " +
  "sm:grid-flow-col sm:auto-cols-fr sm:grid-cols-none";
/**
 * A tab (role="tab" with aria-selected, or a link with aria-current="page"): 44 px below 640 px, 42 px
 * above. The selected tab is semibold; wrap a link tab's label in <TabLabel> so the row does not
 * shift when it changes (`Tab` does this itself).
 */
export const tab =
  "inline-flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-control border border-tab-border bg-tab px-2.5 py-2 max-sm:flex-col max-sm:gap-1 max-sm:px-1.5 max-sm:text-xs max-sm:leading-tight sm:min-h-[42px] " +
  "text-dense font-semibold text-heading transition-colors duration-150 ease-out hover:border-kpi-icon/50 " +
  "aria-selected:bg-tab-active aria-selected:text-white aria-selected:shadow-[inset_0_-3px_0_var(--color-tab-underline)] " +
  "aria-[current=page]:bg-tab-active aria-[current=page]:text-white aria-[current=page]:shadow-[inset_0_-3px_0_var(--color-tab-underline)] " +
  focusRing;

/**
 * "On this page" jump links, for anchors to sections that are all on screen (the report's sections).
 * Use the tab grid (`tab`, `Tabs`) only when picking one hides the others. `jumpList` is the row
 * (swipes sideways below 640 px); `jumpLink` a small pill, the section in view marked with a primary
 * underline through aria-current="location" (or "true").
 */
export const jumpList = "flex flex-wrap gap-1.5 max-sm:-m-1.5 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:p-1.5";
export const jumpLink =
  "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-tag border border-line bg-surface px-3 text-dense font-semibold text-fg-muted underline-offset-[5px] sm:min-h-9 " +
  "transition-colors duration-150 ease-out hover:border-kpi-icon/50 hover:text-heading " +
  "aria-[current=location]:text-heading aria-[current=location]:underline aria-[current=location]:decoration-primary aria-[current=location]:decoration-[3px] " +
  "aria-[current=true]:text-heading aria-[current=true]:underline aria-[current=true]:decoration-primary aria-[current=true]:decoration-[3px] " +
  focusRing;

/** Inline text link with a soft underline and primary hover text. */
export const link =
  "rounded-tag font-semibold text-heading underline decoration-kpi-icon/45 underline-offset-2 transition-colors duration-150 ease-out " +
  "hover:text-primary " +
  focusRing;

/**
 * A standalone small control (a link or button on its own line, a disclosure summary, a breadcrumb):
 * 44 px tall below 640 px, its natural height above. Not for links inside running text.
 */
export const tapTarget = "inline-flex min-h-11 items-center sm:min-h-0";

/** Expand an inline link's hit area without enlarging the surrounding line box. */
export const inlineTap = "relative after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']";

/** Underlined name link in a table's first column. */
export const nameLink = link;

export type Tone = "neutral" | "accent" | "info" | "ok" | "warn" | "bad";

const TAG_TONES: Record<Tone, string> = {
  neutral: "bg-line-soft text-fg-muted",
  accent: "bg-accent-50 text-accent-800",
  info: "bg-accent-50 text-accent-800",
  ok: "bg-ok-50 text-ok-600",
  warn: "bg-warn-50 text-warn-700",
  bad: "bg-bad-50 text-bad-700",
};

/** Compact status pill; use one only when it changes what the user does. */
export function tag(tone: Tone = "neutral"): string {
  return `inline-flex min-w-0 max-w-full shrink-0 items-center gap-1 whitespace-nowrap rounded-tag px-2 py-0.5 text-xs font-medium ${TAG_TONES[tone]}`;
}

/** Panel surface: light gradient, soft border, 12 px radius and subtle shadow. */
export const panel = "min-w-0 rounded-panel border border-panel-border bg-panel shadow-panel";

/** Menu, listbox and popover surface with an overlay shadow. */
export const overlay = "rounded-panel border border-panel-border bg-panel p-1 shadow-overlay";

/** A row inside a menu or listbox: 36 px (44 px below 640 px). */
export const menuRow =
  "flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-sm text-fg sm:min-h-9 " +
  "transition-colors duration-150 ease-out hover:bg-accent-50 hover:text-heading " +
  "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus";
