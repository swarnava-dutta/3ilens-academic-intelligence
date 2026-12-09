# 3iLens design system

What the app actually uses. Keep this file by hand and in step with the code; do not regenerate it.

The look follows the client-approved demo (`3iLens_Live_Interactive_Demo.html`):

- a navy gradient rail with the 3-bar logo, profile card and target card;
- a greeting header with top tools;
- an Executive Summary band of white KPI cards on a blue gradient;
- a tab grid;
- dense icon-titled panels on a pale cool canvas.

It is colourful but classy, and easy to read without information overload: big numbers with short captions, colour-coded pills, and charts instead of walls of text. Each screen still leads with one focal module and one primary action, and shows each number once with its basis.

## Where the values live

- **Theme (the one source):** the `@theme static` block in `frontend/src/app/globals.css`. Every colour, type size, radius, shadow, container width, the page gutter and the motion defaults live there, and every utility class comes from it (`bg-primary`, `text-fg-muted`, `border-border-strong`, `text-dense`, `rounded-panel`, `shadow-overlay`, `max-w-app`, `px-gutter`). `static` keeps every token on `:root` as a CSS variable (`var(--color-series-1)`) for inline styles and SVG.
- **Two layers:** the palette holds the hex values, named by scale (`ink-*`, `accent-*`, `ok-*`, `warn-*`, `bad-*`, `line*`, `series-*`, `seq-*`). The semantic names (`primary`, `secondary`, `success`, `warning`, `danger`, `info`, `fg`, `heading`, `border`, `ring`, ...) each point at one palette value. **New code uses the semantic names.** The palette names keep working, so existing pages need no change.
- **Hex copies:** `frontend/src/theme/index.ts` (`palette`, `themeColor`, `series`, `seriesContext`, `sequential`, `wrongHatch`) only for what cannot read a CSS variable: the viewport `themeColor` and colours baked into exported images. `backend/tests/test_theme_tokens.py` fails when a copy drifts from `globals.css`, or when `app/icon.svg` stops using `ink-900` and `highlight`.
- **Literal mirrors still to move onto `@/theme`:** `SERIES` / `SEQUENTIAL` / `CONTEXT` / `STATUS` in `components/charts/core.tsx` and `COLOR` / `WRONG_HATCH` in `components/report/summary/tokens.ts` (same values today), and the PDF palette at the top of `backend/reports.py` (Python; a later follow-up).
- **Class merging:** `cn()` in `frontend/src/lib/utils.ts` is told about the custom sizes, radii, shadows, spacing and containers, so `text-dense` is not dropped next to a text colour. Add new size, radius, shadow, spacing or container tokens there too.
- **Components:** `frontend/src/components/ui/`, imported from `@/components/ui` (see "Components" below). The older exports (`btnPrimary`, `fieldClass`, `Card` and `TH` in `cohort/card`, `SectionCard`, `Panel` in `owner/states`, ...) keep their names and props and are built on these.

## Palette

The approved demo uses navy gradients, blue interactions, lime/mint/cyan branding and cool white panels. Values live in `globals.css`; `theme/index.ts` mirrors them for viewport and exported-image colours.

| Tokens | Values |
|---|---|
| `ink-900`, `ink-800`, `ink`, `muted` | `#052b4b`, `#00466e`, `#10243e`, `#516a7e` |
| `on-ink-muted`, `ring-on-ink`, `highlight`, `lime`, `mint` | `#c5dcea`, `#7fe3f0`, `#08b5cd`, `#c5f35a`, `#5de1a2` |
| `canvas`, `surface`, `sunken` | `#eff7fb`, `#ffffff`, `#eaf5fa` |
| `line`, `line-soft`, `line-strong` | `#d3e0e8`, `#e1e9ee`, `#7d93a3` |
| `accent-50`, `accent-500`, `accent-600`, `accent-700`, `accent-800` | `#e9f7fd`, `#0877a9`, `#0875b7`, `#045b91`, `#03466e` |
| `ok-50`, `ok-500`, `ok-600` | `#ddf5df`, `#199d52`, `#176b31` |
| `warn-50`, `warn-500`, `warn-700` | `#fff1ca`, `#b27a11`, `#94610d` |
| `bad-50`, `bad-600`, `bad-700` | `#ffe5df`, `#c83c3c`, `#a63131` |
| `ok-on-ink`, `warn-on-ink`, `bad-on-ink` | `#8fe3a5`, `#ffd36b`, `#ffb0a3` |
| `series-1`, `series-2`, `series-3`, `series-4`, `series-context` | `#398de4`, `#22b5ad`, `#6cc84e`, `#ffca25`, `#a6a0d9` |
| `seq-1`, `seq-2`, `seq-3`, `seq-4`, `seq-5` | `#e1eef5`, `#b9dcef`, `#7fc0e3`, `#2b8fcf`, `#0b5f93` |
| `right`, `wrong`, `blank` | `#25b09b`, `#ef9d72`, `#a6a0d9` |
| `table-head`, `table-head-foreground`, `panel-border`, `kpi-icon` | `#e1eef5`, `#152c41`, `#cedce4`, `#087f9d` |
| `tab`, `tab-border`, `tab-underline`, `dialog-head`, `toast` | `#eaf5fa`, `#d6e4eb`, `#13c5db`, `#eaf7fc`, `#063b5a` |
| `panel-warn`, `panel-warn-border`, `panel-info` | `#fff7f4`, `#f0d9d2`, `#eef9fc` |
| `notice-info`, `notice-warn`, `profile-border`, `target-border` | `#119bb8`, `#dba34d`, `#48718b`, `#5685a1` |

- `primary = accent-600`, `primary-hover = accent-700`, `secondary = ink-900`, `nav-active = accent-500`; foregrounds on primary and secondary are white.
- `fg` and `heading` use `ink`; `fg-muted` uses `muted`. State text uses `ok-600`, `warn-700`, `bad-600`; brighter state and answer-outcome colours are chart fills with readable labels.
- `border`, `border-soft`, `border-strong` use the corresponding line tokens. `ring = #0b8fb0`; focus is 3 px solid with a 2 px offset, and `data-surface="ink"` switches it to `ring-on-ink`.
- Chart series follow subject identity: Physics, Chemistry, Botany/Biology, Zoology, then context. Keep labels, patterns or symbols alongside colour.
- Gradients are `@utility` classes: `bg-app`, `bg-rail`, `bg-nav-active`, `bg-summary`, `bg-kpi`, `bg-tab-active`, `bg-panel`, `bg-panel-plan`, `bg-primary-gradient`, `bg-track`, `bg-track-lime`, `bg-avatar`. Their exact stops are in `globals.css` and `.run/demo-ui/TOKENS_PLAN.md`.
- The logo has 9 px bars, 4 px gaps, 5 px radii and 20/30/43 px heights. Its wordmark is 30 px bold with -1 px tracking; `sm` uses 15/23/30 px bars and a 23 px wordmark. The optional 11 px tagline uses `logo-tagline` (`#e2f2ff`) on navy and `fg-muted` on light.

## Type

`font-sans` is the system stack: "Segoe UI", "Segoe UI Variable Text", system-ui, -apple-system, "Helvetica Neue", Roboto, Arial, sans-serif. Fira Code remains `font-mono` through `next/font`. Body is 14 px/1.35 with tabular figures; the root rem size stays 16 px.

| Role | Size / line | Weight / tracking | Utility |
|---|---|---|---|
| Page title | 24 px / 1.2 | 700 / -0.025em | `text-title` |
| Summary intro | 24 px / 1.15 | 800 / -0.03em | `text-hero` |
| KPI figure | 26 px / 1.2 | 800 / -0.04em | `text-figure` |
| Panel title | 16 px / 22 px | 700 / -0.02em | `text-base font-bold` |
| Body, controls, nav | 14 px / 20 px | 400; controls 500-600 | `text-sm` |
| Dense cells and descriptions | 13 px / 18 px | 400 | `text-dense` |
| Tags, axes and helper text | 12 px / 16 px | 400-600 | `text-xs` |

Nothing is smaller than 12 px except the logo tagline. Inputs remain 16 px below 640 px to prevent focus zoom.

## Surfaces

- **Spacing** on Tailwind's 4 px grid: 8-12 px inside a group, 16 px between modules, 24-32 px between sections. Panel padding 16 px; table cells `px-3 py-2`. Content area `max-w-app` (1400 px); long text `max-w-reading` (42rem); page gutter `px-gutter` (16 px, 24 px from 640 px).
- **Radii:** `rounded-tag` 10 px, `rounded-control` 8 px, `rounded-panel` 12 px, `rounded-band` 14 px (summary bands; dialogs use 15 px). `rounded-full` remains for dots, ranks, avatars and donuts.
- **Panels:** `bg-panel` gradient on `bg-surface`, 1 px `panel-border`, `rounded-panel`, `shadow-panel`, no hover lift. The title row has an optional lucide icon (in `kpi-icon` colour) beside a 16 px bold title with a divider underneath. The description is `text-dense text-fg-muted`, with one quiet link on the right. Tones: `plan`, `warn`, `info` (demo side column).
- **Shadows:** `shadow-panel` = `0 2px 6px rgb(22 62 91 / 0.04)`; `shadow-overlay` = `0 8px 24px rgb(5 43 75 / 0.14)`; `shadow-dialog` = `0 22px 100px rgb(5 43 75 / 0.25)`. Backdrop `bg-backdrop`, no blur.
- **Summary band** (`KpiBand`): `bg-secondary-hover`, white text, one hero figure with its label in a column half as wide again as the others, up to four figures split by hairlines, one line of basis. Intake, Students, Cohort, Owner and Report only.
- **Buttons:** 36 px tall (44 px below 640 px; `sm` 32 px and `lg` 40 px from 640 px). Primary `bg-primary` (one per screen); secondary white with a `border-strong` edge; quiet primary text; danger only to confirm a destructive action. Disabled `bg-border-soft text-fg-muted` with the reason written next to it. A busy button keeps its colour and width and shows a spinner.
- **Fields:** 36 px (44 px and 16 px text below 640 px), white, `border-strong` edge, `primary` border on focus, `danger` border and a message under it when invalid (linked with aria-describedby). The label sits above (`text-xs font-medium text-fg-muted`).
- **Tags:** `text-xs font-medium`, soft background with the tone's text; neutral is `neutral-soft`. Use one only when it changes what the user does.
- **Tables:** header row `bg-sunken`, `text-xs font-medium text-fg-muted`; rows divided by `border-soft`, hover `canvas`, selected `primary-soft`; numbers right-aligned. At 390 px, at most 4 columns, or rows stacked (`DataTable` does this).
- **Tabs:** the demo tab grid: equal-width buttons with icons on a `tab` background. The active tab is `bg-tab-active` with white text and a 3 px `tab-underline` inset. The label sits in `TabLabel` (an invisible semibold copy holds its width), so the row does not shift when the selection moves; `Tab` does this itself, link tabs wrap their label. `Segmented` for 2-3 view toggles (32 px track, 44 px below 640 px).
- **Notices** (page level): soft background, a 16 px tone icon, `fg` text. The information tone is white with a `border` hairline, because no tint reads against the canvas.
- **Toast:** `secondary` navy, bottom left beside the rail (`left: calc(var(--shell-left) + 1.5rem)`), bottom centre on phones; 4 s (errors 7 s), at most three at once, and the countdown waits while the pointer is over it or focus is inside it.
- **Filters** (`FilterBar`): a visible label above each select, on the canvas or in a panel's toolbar, never in a box of its own. Selects size to their options up to 15rem; on phones they form a two-column grid.
- **Icons:** `lucide-react` only. Sizes: 16 px inline, 22 px in the rail (stroke 1.8), 20 px on panel titles, 30 px in KPI cards. Use them for navigation, actions, state cues, panel titles and KPI cards; never emoji or glyph icons.

## Components

Import from `@/components/ui`. Each one carries the rules above, so a page rarely needs its own classes for these parts. Components marked *client* hold state or take functions: from a Server Component, pass them no functions, and pass icons as elements (`icon={<FileUp />}`), not as `icon={FileUp}`.

| Need | Use | Notes |
|---|---|---|
| A button | `Button` *client*, `LinkButton` | `variant` primary, secondary (default), quiet, danger; `size` sm, md, lg; `icon`, `iconEnd`; `busy` (spinner, keeps width, aria-busy, ignores clicks). `type` defaults to "button". `LinkButton` is a next/link styled the same |
| An icon-only button | `IconButton` *client* | `label` is required (aria-label and tooltip); `touch` for 44 px at every width; `onInk` on navy |
| Raw classes | `btn.primary`, `buttonClass(variant, size)`, `field`, `label`, `helper`, `th`, `td`, `tr`, `tab`, `tabList`, `link`, `nameLink`, `tag(tone)`, `panel`, `overlay`, `menuRow`, `focusRing` | For hand-built markup and older pages |
| A titled block | `Panel` | `title`, `description`, `action` (one quiet link), `flush` for a table |
| A plain box | `Card` | Sign-in and sign-up forms; never inside a Panel |
| The page title | `PageHeader` | `title`, `description` (one line), `controls`, `primary` (one button), `breadcrumbs` |
| Where a detail page sits | `Breadcrumbs` | `items: {label, href?}[]`; the last is the current page |
| The navy band | `KpiBand` | `lead`, up to 4 `items`, `basis`. Each item with `href` is one large link named by its label and figure |
| A figure on a light surface | `Stat` | `label`, `value`, `unit`, `change {text, tone}`, `basis`, `href` |
| A labelled field | `Field` *client* + `Input`, `PasswordInput` (= `PasswordField`), `Textarea`, `Select`, `Combobox` | `Field` gives the control its id, aria-describedby (error, then helper), aria-invalid and required: `<Field label="Email" error={e}><Input name="email" autoComplete="username" /></Field>`. Errors say what is wrong and how to fix it |
| A group of controls | `FieldGroup`, `Checkbox`, `RadioGroup` *client* | `RadioGroup` takes `options`, `value`, `onChange`, `variant="card"` for full-width option cards (the test player), `disabled` to freeze the answers while submitting |
| Pick from a long list | `Combobox` *client* | `options {value, label, meta}`, `multiple`, `noun` for the result count; the ARIA combobox pattern |
| A list of records | `DataTable` *client* | `columns {key, header, cell, align, hideBelow, sortValue}`, `rows`, `rowKey`, `rowHref`, `caption`, `defaultSort`, `empty`, `loading`, `error`. Rows stack below 640 px |
| View switch | `Tabs` / `TabList` / `Tab` / `TabPanel` *client*, `Segmented` | Tabs for sections (at most 7); `Segmented` for 2-3 views |
| A status line | `Tag`, `Notice` | `Tag` only when it changes what the user does; `Notice` at page level |
| Empty, failed, loading | `EmptyState`, `ErrorState`, `Skeleton`, `PanelSkeleton`, `BandSkeleton` | Empty says what is missing and the next step; error says what failed, offers "Try again" and keeps the raw text under "Details"; skeletons are static |
| Ask first | `Dialog` *client*, `ConfirmDialog` | `ConfirmDialog`: `title`, `body`, `confirmLabel`, `tone`, `onConfirm`, `busy` (cannot be dismissed while busy), `error` |
| Say it happened | `ToastProvider` + `useToast()` *client* | `toast({ tone, message, action })`; the area layouts mount the provider. The single controlled `Toast` stays for older pages |
| More actions | `Menu` *client* | `items` of links, buttons or Server Action forms (`action`, for Sign out), `"separator"`, `header`; opens above or below and never crosses the screen edge |
| Progress through a flow | `Stepper` | `steps {id, label, state: upcoming, current, done, error}`; icons as well as colour, no step numbers |
| Upload | `FileDropzone` *client* | Always a "Choose files" button (and "Choose folder"); checks `accept`, `maxFiles`, `maxSizeMb` on drops too and says what it left out |
| Brand | `Logo` | `tone` is the surface (`ink` or `light`), `size`, `wordmark` |
| A person | `Avatar` | A picture or a plain person glyph, never initials; not used in the user menu |

## App shell

- **1024 px and wider:** a fixed 240 px `ink-900` rail: logo mark and "3iLens", the institution with the batch in view and the exam countdown, the navigation for the signed-in role (`components/shell/nav-config.ts`: the student area, or the institute area with Owner and Integrations for the admin only, then How it works), then the signed-in user with Settings or Account, Help and Sign out, the grading-service status (staff) and the proof-of-concept line. The active item is `accent-500` with `aria-current="page"`.
- **Below 1024 px:** a sticky 56 px `ink-900` top bar (menu button, brand, status dot). The menu opens the same content in a 280 px left sheet: a native modal dialog that keeps focus inside, closes on Esc, a backdrop click or a route change, locks the page scroll and slides in over 200 ms.
- **The sheet** opens with focus on its close button; its brand is plain text and its rows are 44 px touch targets (the rail's are 40 px).
- **Areas:** `components/app-shell.tsx` is the shell of both areas (`/student/**` and `/institute/**`); every page keeps the rail, the test player included (a running test asks before a rail or breadcrumb link leaves it). Detail pages show `<Breadcrumbs>` above the title, folded to one back link on a phone. A report keeps the rail: the area decides the view (students always get the student view; staff open the teacher view with "Preview as student").
- **Shell offsets:** `--shell-top` is the height of the bar above the content (0 beside the rail, 56 px otherwise); `--shell-left` is the rail's width beside the content (15rem from 1024 px, else 0). Sticky elements use `top: var(--shell-top)`; scroll targets stop at `var(--shell-top) + 1rem`; fixed elements on the left offset by `--shell-left`.
- **Countdown:** the exam countdown lives in the rail only ("NEET in 145 days", "about" when the batch has no exam date and the date is assumed; the tooltip gives the date). Pages do not repeat it.
- `html` keeps `scrollbar-gutter: stable`, so locking the scroll under a dialog does not shift the page.
- Page titles live in the page (`PageHeader`), not the shell. Browser title: "%s | 3iLens".

## Motion

- Nothing animates on page load. Colour, background, border and opacity change over 150 ms ease-out; the sheet and drawer slide over 200 ms; dialogs fade in over 150 ms. No hover lift, pulsing or shimmer; skeletons are static. `sair-flash` highlights a question card a link jumped to.
- `--default-transition-duration` (150 ms) and `--default-transition-timing-function` (ease-out) are set in the theme, so a bare `transition-colors` already follows the rule.
- `prefers-reduced-motion` turns animations and transitions off (`globals.css`).

## Rules

- Text contrast at least 4.5:1; meaningful marks at least 3:1.
- Visible focus everywhere: a 2 px outline with a 2 px offset in `var(--focus-ring)` (`:focus-visible` in `globals.css`, `focusRing` / `outline-focus` in classes). It is `ring` (primary) by default and `ring-on-ink` inside any `data-surface="ink"` element (rail, top bar, sheet, summary band, toast); a light overlay inside one (`Dialog`, `Popover`) sets `data-surface="light"` to switch back. On ink surfaces the ring colour wins over any outline-colour class.
- Every field has a visible label. Below 640 px every control is a 44 px touch target (buttons, fields, tabs, segments, menu rows, the top bar and sheet).
- No horizontal page scroll at 390 px; wide tables scroll inside their panel or drop columns.
- Not used, on purpose: purple or indigo themes, glass or blur, glow or decorative blobs, uppercase eyebrows, NEW / BETA pills, fade-in or count-up numbers, and gradients other than the demo's named surfaces.
