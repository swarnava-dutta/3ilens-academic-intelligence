"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { menuRow, overlay } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

/** Space kept between an open panel and the edge of the window. */
const EDGE = 8;

/** Menu item classes (links and buttons inside a Popover). */
export const menuItem = cn(menuRow, "disabled:cursor-not-allowed disabled:opacity-60");

/**
 * A button that toggles a small panel (Export menu, More filters, the drawer's More menu, the
 * cohort's exam date and Share menu). Closes on outside click and Esc (focus returns to the
 * button). `children` may be a function of close() so an item can dismiss the panel.
 */
export function Popover({
  label,
  icon,
  srLabel,
  align = "right",
  buttonClassName,
  panelClassName,
  disabled,
  title,
  chevron = true,
  children,
}: {
  label: ReactNode;
  icon?: ReactNode;
  /** Accessible name when `label` is visually hidden on small screens. */
  srLabel?: string;
  align?: "left" | "right";
  buttonClassName?: string;
  panelClassName?: string;
  disabled?: boolean;
  title?: string;
  /** A chevron after the label that turns while the panel is open. */
  chevron?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const buttonId = `${panelId}-button`;
  // By id, not a ref: close() is handed to render-time children.
  const focusButton = () => document.getElementById(buttonId)?.focus();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault(); // inside the drawer, Esc closes this menu, not the whole dialog
        setOpen(false);
        document.getElementById(buttonId)?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, buttonId]);

  // `align` is a preference: a panel that would cross the window's edge (a right-aligned menu under a
  // button that sits at the left on a phone) opens from the other side instead.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    el.style.left = "";
    el.style.right = "";
    const r = el.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    if (r.left < EDGE) {
      el.style.left = "0px";
      el.style.right = "auto";
    } else if (r.right > width - EDGE) {
      el.style.right = "0px";
      el.style.left = "auto";
    }
  }, [open]);

  const close = () => {
    setOpen(false);
    focusButton();
  };

  return (
    <div ref={root} className="relative">
      <button
        id={buttonId}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={srLabel}
        disabled={disabled}
        title={title}
        onClick={() => setOpen((v) => !v)}
        className={buttonClassName}
      >
        {icon}
        {label}
        {chevron ? (
          <ChevronDown className={cn("size-4 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")} strokeWidth={1.75} aria-hidden />
        ) : null}
      </button>
      {open ? (
        <div
          ref={panel}
          id={panelId}
          data-surface="light"
          className={cn(
            overlay,
            "absolute top-full z-30 mt-1 max-w-[calc(100vw-2rem)] min-w-56 print:hidden",
            align === "right" ? "right-0" : "left-0",
            panelClassName,
          )}
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      ) : null}
    </div>
  );
}
