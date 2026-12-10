"use client";

import {
  createContext,
  Children,
  useContext,
  useId,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type CSSProperties,
} from "react";
import { cn } from "@/lib/utils";
import { tab, tabList } from "./styles";
import { renderIcon, type IconProp } from "./icon";

interface TabsState {
  value: string;
  select: (value: string) => void;
  baseId: string;
}

const TabsContext = createContext<TabsState | null>(null);

function useTabs(): TabsState {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error("Tab, TabList and TabPanel must be inside <Tabs>.");
  return ctx;
}

const slug = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "_");

/**
 * ARIA tabs (arrow keys, Home and End move and select). Controlled with `value` + `onValueChange`,
 * or uncontrolled with `defaultValue`. At most seven tabs, and none that repeats a rail destination.
 * Tabs switch the view (one panel at a time); links to sections that are all on screen use the
 * lighter `jumpList` / `jumpLink` instead, so the tab look always means "this hides the rest".
 */
export function Tabs({
  value,
  defaultValue,
  onValueChange,
  className,
  children,
}: {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const [own, setOwn] = useState(defaultValue ?? "");
  const baseId = useId();
  const current = value ?? own;
  const select = (next: string) => {
    if (value === undefined) setOwn(next);
    onValueChange?.(next);
  };
  return (
    <TabsContext value={{ value: current, select, baseId }}>
      <div className={cn("min-w-0", className)}>{children}</div>
    </TabsContext>
  );
}

export function TabList({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
    const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next =
      e.key === "ArrowRight"
        ? (at + 1) % tabs.length
        : e.key === "ArrowLeft"
          ? (at - 1 + tabs.length) % tabs.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? tabs.length - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} style={{ "--tab-count": Math.max(Children.toArray(children).length, 1) } as CSSProperties} className={cn(tabList, "sm:grid-flow-row sm:grid-cols-[repeat(var(--tab-count),minmax(0,1fr))]", className)}>
      {children}
    </div>
  );
}

/**
 * A tab label that keeps its width when the tab turns semibold: an invisible semibold copy sits in the
 * same grid cell and sets the width. Use it inside link tabs styled with `tab`.
 */
export function TabLabel({ children }: { children: ReactNode }) {
  return (
    <span className="inline-grid min-w-0 max-w-full whitespace-normal text-center">
      <span className="col-start-1 row-start-1">{children}</span>
      <span aria-hidden className="invisible col-start-1 row-start-1 font-semibold">
        {children}
      </span>
    </span>
  );
}

export function Tab({
  value,
  disabled,
  icon,
  className,
  children,
}: {
  value: string;
  disabled?: boolean;
  icon?: IconProp;
  className?: string;
  children: ReactNode;
}) {
  const { value: current, select, baseId } = useTabs();
  const selected = current === value;
  return (
    <button
      type="button"
      role="tab"
      id={`${baseId}-tab-${slug(value)}`}
      aria-controls={`${baseId}-panel-${slug(value)}`}
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      onClick={() => select(value)}
      className={cn(tab, "disabled:cursor-not-allowed disabled:opacity-60", className)}
    >
      {icon ? <span aria-hidden className="flex size-[18px] shrink-0 items-center justify-center [&>svg]:size-[18px]">{renderIcon(icon, "size-[18px] shrink-0")}</span> : null}
      <TabLabel>{children}</TabLabel>
    </button>
  );
}

export function TabPanel({ value, className, children }: { value: string; className?: string; children: ReactNode }) {
  const { value: current, baseId } = useTabs();
  const selected = current === value;
  return (
    <div
      role="tabpanel"
      id={`${baseId}-panel-${slug(value)}`}
      aria-labelledby={`${baseId}-tab-${slug(value)}`}
      hidden={!selected}
      tabIndex={0}
      className={cn("min-w-0 pt-4 focus-visible:outline-offset-4", className)}
    >
      {selected ? children : null}
    </div>
  );
}

/**
 * Two or three view toggles (single / batch, student / teacher): a 32 px sunken track with a border
 * (so it also shows on the canvas), the selected segment white with a border-strong edge. Each
 * segment is a button with aria-pressed. Below 640 px the track is 44 px tall, so each segment is a
 * full touch target.
 */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: ReactNode; disabled?: boolean }[];
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex max-w-full items-stretch gap-1 rounded-control border border-tab-border bg-tab p-0.5", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative inline-flex min-h-11 min-w-0 items-center justify-center rounded-control border px-3 text-dense font-semibold transition-colors duration-150 ease-out sm:min-h-9",
              // The hit area reaches the track's outer edge (44 px below 640 px).
              "after:absolute after:inset-x-0 after:-inset-y-[3px] after:content-['']",
              "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60",
              on ? "border-transparent bg-tab-active text-white shadow-[inset_0_-3px_0_var(--color-tab-underline)]" : "border-transparent text-heading hover:border-tab-border hover:bg-accent-50",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
