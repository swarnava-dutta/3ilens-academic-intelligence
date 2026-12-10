"use client";

import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Children, Fragment, isValidElement, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { EmptyState, Skeleton } from "./states";
import { focusRing, nameLink, td, th, tr } from "./styles";

type Breakpoint = "sm" | "md" | "lg" | "xl";

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Numbers are right-aligned. */
  align?: "left" | "right" | "center";
  /** Hide the column below this width (at 390 px show at most 4 columns). */
  hideBelow?: Breakpoint;
  /** Makes the column sortable by this value (nulls last). */
  sortValue?: (row: T) => string | number | null | undefined;
  /** The header as plain text, for the stacked phone layout when `header` is not a string. */
  label?: string;
  /** Give actions their own full-width, unlabelled line in the stacked phone layout. */
  stackFull?: boolean;
  className?: string;
}

export type SortState = { key: string; dir: "asc" | "desc" };

/** Literal classes, so Tailwind sees them; important, so they also beat the stacked layout's display. */
const HIDE: Record<Breakpoint, string> = {
  sm: "max-sm:hidden!",
  md: "max-md:hidden!",
  lg: "max-lg:hidden!",
  xl: "max-xl:hidden!",
};

const ALIGN = { left: "text-left", right: "text-right", center: "text-center" } as const;
/** `.row-meta` inside a linked first cell: an inline-block (full width) does not inherit the link's underline. */
const ROW_META = "[&_.row-meta]:inline-block [&_.row-meta]:w-full [&_.row-meta]:no-underline";
const CONTENT_WRAPPERS = new Set(["div", "span", "p", "section", "article", "header", "footer", "aside", "main", "nav", "ul", "ol", "li", "dl", "dt", "dd"]);

/** Inspect structural wrappers, while leaving custom components and native controls to React. */
function hasCellContent(content: ReactNode): boolean {
  return Children.toArray(content).some((child) => {
    if (typeof child === "string") return child.trim().length > 0;
    if (!isValidElement<{
      children?: ReactNode;
      dangerouslySetInnerHTML?: { __html: unknown };
      "aria-label"?: string;
      role?: string;
    }>(child)) return true;
    const wrapper = child.type === Fragment || (typeof child.type === "string" && CONTENT_WRAPPERS.has(child.type));
    if (!wrapper || child.props["aria-label"] || (child.props.role && child.props.role !== "none" && child.props.role !== "presentation")) return true;
    const html = child.props.dangerouslySetInnerHTML?.__html;
    if (typeof html === "string" ? html.trim().length > 0 : html != null) return true;
    return hasCellContent(child.props.children);
  });
}

function compare(a: string | number | null | undefined, b: string | number | null | undefined): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/**
 * A data table for lists of records (tests, attempts, assignments, reports). Below 640 px each row
 * stacks into a block: the first column as its title, then inline, wrapping "label: value" metadata.
 * `stack="never"` keeps compact numeric comparisons in a table at every width.
 *
 * - `rowHref` links each row: the first column's text becomes the link and its hit area stretches
 *   over the whole row. Give any other control in a row `relative z-10` so it stays clickable.
 *   Give the first cell's secondary line (city, batches, subjects) `className="row-meta"` so only
 *   the name is underlined.
 * - Sorting: a column with `sortValue` gets a sort button in its header (aria-sort on the cell).
 *   Uncontrolled from `defaultSort`, or controlled with `sort` + `onSortChange`.
 * - States: `loading` (static skeleton rows), `error` (an ErrorState node) and `empty` (an
 *   EmptyState node) replace the body.
 *
 * Client component: column `cell` functions cannot cross from a Server Component.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  rowHref,
  caption,
  defaultSort,
  sort: sortProp,
  onSortChange,
  empty,
  loading = false,
  error,
  loadingRows = 4,
  className,
  dense = false,
  stack,
  flush = false,
}: {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[] | null | undefined;
  rowKey: (row: T) => string | number;
  rowHref?: (row: T) => string | null | undefined;
  /** What the table lists; read by assistive tech (visually hidden). */
  caption: string;
  defaultSort?: SortState;
  sort?: SortState | null;
  onSortChange?: (sort: SortState) => void;
  empty?: ReactNode;
  loading?: boolean;
  error?: ReactNode;
  loadingRows?: number;
  className?: string;
  dense?: boolean;
  /** Keep the table layout on phones, with any horizontal scrolling inside the table container. */
  stack?: "never";
  /** Explicit phone inset for an unpadded parent; Panel supplies its inset through inheritance. */
  flush?: boolean;
}) {
  const [ownSort, setOwnSort] = useState<SortState | null>(defaultSort ?? null);
  const sort = sortProp !== undefined ? sortProp : ownSort;
  const stacked = stack !== "never";
  const phoneRow = stacked &&
    "max-sm:flex max-sm:flex-wrap max-sm:items-baseline max-sm:gap-x-3 max-sm:gap-y-1 max-sm:border-b max-sm:border-line-soft max-sm:py-3 max-sm:last:border-b-0";
  const phoneInset = stacked && (flush ? "max-sm:px-3" : "max-sm:px-[var(--table-phone-inset,0px)]");

  const sorted = useMemo(() => {
    const list = rows ? [...rows] : [];
    const col = sort ? columns.find((c) => c.key === sort.key) : undefined;
    if (!sort || !col?.sortValue) return list;
    const value = col.sortValue;
    list.sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      // Nulls stay last in both directions.
      if (va === null || va === undefined || vb === null || vb === undefined) return compare(va, vb);
      return sort.dir === "asc" ? compare(va, vb) : -compare(va, vb);
    });
    return list;
  }, [rows, columns, sort]);

  const toggle = (key: string) => {
    const next: SortState = sort?.key === key && sort.dir === "asc" ? { key, dir: "desc" } : { key, dir: "asc" };
    if (sortProp === undefined) setOwnSort(next);
    onSortChange?.(next);
  };

  if (error) return <div className={cn("py-3 px-[var(--table-phone-inset,0px)] sm:px-4", flush && "max-sm:px-3", className)}>{error}</div>;
  if (!loading && sorted.length === 0)
    return <div className={cn("py-3 px-[var(--table-phone-inset,0px)] sm:px-4", flush && "max-sm:px-3", className)}>{empty ?? <EmptyState title="Nothing to show yet." />}</div>;

  return (
    <div aria-busy={loading || undefined} className={cn("min-w-0 max-w-full overflow-x-auto rounded-control", className)}>
      {loading ? (
        <span role="status" className="sr-only">
          Loading {caption.toLocaleLowerCase()}
        </span>
      ) : null}
      {/* Explicit roles keep the table semantics when the phone layout turns rows into blocks. */}
      <table role="table" className={cn("w-full border-collapse text-left", stacked && "max-sm:block")}>
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup" className={cn(stacked && "max-sm:sr-only")}>
          <tr role="row">
            {columns.map((c) => {
              const sortable = Boolean(c.sortValue);
              const current = sort?.key === c.key ? sort.dir : null;
              const Icon = current === "asc" ? ArrowUp : current === "desc" ? ArrowDown : ArrowUpDown;
              return (
                <th
                  key={c.key}
                  role="columnheader"
                  scope="col"
                  aria-sort={sortable ? (current === "asc" ? "ascending" : current === "desc" ? "descending" : "none") : undefined}
                  className={cn(
                    th,
                    dense && "px-2 py-1.5",
                    ALIGN[c.align ?? "left"],
                    c.hideBelow && HIDE[c.hideBelow],
                    !stacked && "max-sm:text-xs",
                    !stacked && !sortable && "max-sm:px-1.5",
                    sortable && "p-0",
                  )}
                >
                  {sortable ? (
                    <button
                      type="button"
                      onClick={() => toggle(c.key)}
                      className={cn(
                        "inline-flex min-h-11 w-full items-center gap-1 px-2.5 py-2 font-bold hover:text-primary sm:min-h-0",
                        dense && "px-2 py-1.5",
                        !stacked && "max-sm:px-1.5 max-sm:text-xs max-sm:whitespace-nowrap",
                        c.align === "right" && "flex-row-reverse",
                        current && "text-heading",
                        focusRing,
                        "focus-visible:-outline-offset-2",
                      )}
                    >
                      {/* One child, so a right-aligned (reversed) header never reorders a fragment's parts. */}
                      <span>{c.header}</span>
                      <Icon className={cn("size-3.5 shrink-0", !current && "opacity-60")} strokeWidth={1.75} aria-hidden />
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody role="rowgroup" className={cn(stacked && "max-sm:block")}>
          {loading
            ? Array.from({ length: loadingRows }, (_, i) => (
                <tr key={i} role="row" aria-hidden className={cn("border-b border-border-soft last:border-b-0", phoneRow, phoneInset)}>
                  {columns.map((c, ci) => (
                    <td
                      key={c.key}
                      role="cell"
                      className={cn(
                        td,
                        dense && "px-2 py-1.5",
                        c.hideBelow && HIDE[c.hideBelow],
                        stacked ? "max-sm:inline-flex max-sm:w-full max-sm:basis-full max-sm:min-w-0 max-sm:max-w-full max-sm:border-b-0 max-sm:px-0 max-sm:py-0.5" : "max-sm:px-1.5 max-sm:text-xs",
                        stacked && ci === 0 && "max-sm:w-full max-sm:basis-full max-sm:pb-1",
                        stacked && ci > 1 && "max-sm:hidden",
                      )}
                    >
                      <Skeleton className={cn("h-4", ci === 0 ? "w-40 max-w-full" : "w-16")} />
                    </td>
                  ))}
                </tr>
              ))
            : sorted.map((row) => {
                const href = rowHref?.(row) ?? null;
                return (
                  <tr
                    key={rowKey(row)}
                    role="row"
                    className={cn(tr, "relative", phoneRow, phoneInset, href && "cursor-pointer")}
                  >
                    {columns.map((c, ci) => {
                      const content = c.cell(row);
                      const first = ci === 0;
                      const stackLabel = c.label ?? (typeof c.header === "string" ? c.header : null);
                      const hasContent = hasCellContent(content);
                      return (
                        <td
                          key={c.key}
                          role="cell"
                          className={cn(
                            td,
                            dense && "px-2 py-1.5",
                            ALIGN[c.align ?? "left"],
                            c.align === "right" && "whitespace-nowrap",
                            c.hideBelow && HIDE[c.hideBelow],
                            stacked && "max-sm:min-w-0 max-sm:max-w-full max-sm:border-b-0 max-sm:px-0 max-sm:text-left max-sm:whitespace-normal",
                            stacked && (first
                              ? "max-sm:block max-sm:w-full max-sm:basis-full max-sm:pt-0 max-sm:pb-1 max-sm:text-sm"
                              : c.stackFull
                                ? "max-sm:flex max-sm:w-full max-sm:basis-full max-sm:flex-wrap max-sm:items-center max-sm:justify-start max-sm:gap-2 max-sm:py-1"
                                : "max-sm:inline-flex max-sm:flex-wrap max-sm:items-baseline max-sm:gap-x-1.5 max-sm:gap-y-0.5 max-sm:py-0.5"),
                            stacked && !first && !hasContent && "max-sm:hidden",
                            !stacked && "max-sm:px-1.5 max-sm:text-xs",
                            c.className,
                            // Title and action lines take the full width; other cells wrap inline as label: value pairs.
                            stacked && (first || c.stackFull ? "max-sm:w-full! max-sm:basis-full!" : "max-sm:w-auto! max-sm:basis-auto!"),
                            stacked && "max-sm:min-w-0! max-sm:max-w-full!",
                          )}
                        >
                          {stacked && !first && !c.stackFull && hasContent && stackLabel ? (
                            <span aria-hidden className="shrink-0 text-left text-xs text-fg-muted sm:hidden">
                              {stackLabel}:
                            </span>
                          ) : null}
                          {first && href ? (
                            <Link href={href} className={cn(nameLink, ROW_META, "after:absolute after:inset-0 after:content-['']", stacked && "max-sm:wrap-anywhere")}>
                              {content}
                            </Link>
                          ) : (
                            <span
                              className={cn(
                                "min-w-0",
                                first && "font-semibold text-heading",
                                stacked && "max-sm:wrap-anywhere",
                                stacked && c.stackFull && "max-sm:flex max-sm:w-full max-sm:flex-wrap max-sm:items-center max-sm:justify-start max-sm:gap-2 max-sm:[&>div]:flex max-sm:[&>div]:flex-wrap max-sm:[&>div]:justify-start max-sm:[&>div]:gap-2",
                              )}
                            >
                              {content}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
        </tbody>
      </table>
    </div>
  );
}
