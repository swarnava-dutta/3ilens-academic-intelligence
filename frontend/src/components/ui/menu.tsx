"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import { renderIcon, type IconProp } from "./icon";
import { buttonClass, menuRow, overlay, type ButtonSize, type ButtonVariant } from "./styles";

export interface MenuItem {
  label: ReactNode;
  /** A quieter second line. */
  description?: ReactNode;
  icon?: IconProp;
  /** A link item (closes the menu when followed). */
  href?: string;
  /** Opens the link as a download or in a new tab. */
  download?: boolean | string;
  external?: boolean;
  /** A button item. */
  onSelect?: () => void;
  /**
   * A form item that posts a Server Action (Sign out must be a form button, never a link, so a
   * prefetch can never sign anyone out).
   */
  action?: (formData: FormData) => void | Promise<void>;
  disabled?: boolean;
  /** Why it is disabled; shown as its description. */
  disabledReason?: ReactNode;
  tone?: "default" | "danger";
}

export type MenuEntry = MenuItem | "separator";

/** Space kept between the menu and the window's edge. */
const EDGE = 8;

/**
 * A menu button (the ARIA menu pattern): "More", "Export", the user menu. Down, Up, Home and End
 * move through the items, a letter jumps to the next item starting with it, Enter or Space picks,
 * Esc closes and returns focus to the button, Tab closes.
 *
 * The menu is fixed to the window and placed against the button: below it, or above when there is
 * no room (the user menu at the foot of the rail), and moved sideways so it never crosses the edge
 * of a phone screen. `align` is the preferred side.
 */
export function Menu({
  label,
  items,
  icon,
  srLabel,
  header,
  align = "start",
  variant = "secondary",
  size = "md",
  chevron = true,
  buttonClassName,
  className,
  disabled,
}: {
  /** The button's text. */
  label: ReactNode;
  items: readonly MenuEntry[];
  icon?: IconProp;
  /** The accessible name when `label` is an icon or hidden on small screens. */
  srLabel?: string;
  /** Non-interactive block at the top (the user menu's name, role and institution). */
  header?: ReactNode;
  align?: "start" | "end";
  variant?: ButtonVariant;
  size?: ButtonSize;
  chevron?: boolean;
  /** Replaces the button's own classes (the rail's user row). */
  buttonClassName?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef<"first" | "last">("first");
  const id = useId();

  const itemsIn = () => Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    setPos(null);
    if (refocus) button.current?.focus();
  }, []);

  const place = useCallback(() => {
    const b = button.current?.getBoundingClientRect();
    const m = menu.current;
    if (!b || !m) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const width = m.offsetWidth;
    const height = m.offsetHeight;
    let left = align === "end" ? b.right - width : b.left;
    left = Math.min(Math.max(left, EDGE), Math.max(vw - width - EDGE, EDGE));
    const below = b.bottom + 4;
    const top = below + height > vh - EDGE && b.top - 4 - height >= EDGE ? b.top - 4 - height : below;
    setPos({ top, left, minWidth: Math.max(b.width, 224) });
  }, [align]);

  // Place before paint, then focus the first (or last) item.
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const list = itemsIn();
    (focusOnOpen.current === "last" ? list[list.length - 1] : list[0])?.focus();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close(false);
    };
    const onMove = () => place();
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, close, place]);

  const openWith = (where: "first" | "last") => {
    focusOnOpen.current = where;
    setOpen(true);
  };

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openWith(e.key === "ArrowDown" ? "first" : "last");
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = itemsIn();
    const at = list.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (e.key === "ArrowDown") next = (at + 1) % list.length;
    else if (e.key === "ArrowUp") next = (at - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // inside a dialog, Esc closes this menu, not the dialog
      close();
      return;
    } else if (e.key === "Tab") {
      close(false);
      return;
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      const ch = e.key.toLocaleLowerCase();
      const order = [...list.slice(at + 1), ...list.slice(0, at + 1)];
      const hit = order.find((el) => el.textContent?.trim().toLocaleLowerCase().startsWith(ch));
      if (hit) next = list.indexOf(hit);
    }
    if (next === null || !list.length) return;
    e.preventDefault();
    list[next]?.focus();
  };

  const row = (item: MenuItem) =>
    cn(
      menuRow,
      "items-start",
      item.tone === "danger" && "text-danger hover:bg-danger-soft hover:text-danger",
      item.disabled && "cursor-not-allowed text-fg-muted hover:bg-transparent hover:text-fg-muted",
    );

  const body = (item: MenuItem) => (
    <>
      {item.icon ? <span className="mt-0.5">{renderIcon(item.icon)}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="block">{item.label}</span>
        {item.description || (item.disabled && item.disabledReason) ? (
          <span className="mt-0.5 block text-xs text-fg-muted">{item.disabled ? item.disabledReason ?? item.description : item.description}</span>
        ) : null}
      </span>
    </>
  );

  const renderItem = (item: MenuItem, key: number) => {
    if (item.disabled)
      return (
        <div key={key} role="menuitem" aria-disabled="true" tabIndex={-1} className={row(item)}>
          {body(item)}
        </div>
      );
    if (item.href)
      return (
        <Link
          key={key}
          href={item.href}
          role="menuitem"
          tabIndex={-1}
          download={item.download}
          target={item.external ? "_blank" : undefined}
          rel={item.external ? "noreferrer" : undefined}
          prefetch={false}
          onClick={() => close(false)}
          className={row(item)}
        >
          {body(item)}
        </Link>
      );
    if (item.action)
      return (
        <form key={key} role="none" action={item.action}>
          <button type="submit" role="menuitem" tabIndex={-1} className={row(item)}>
            {body(item)}
          </button>
        </form>
      );
    return (
      <button
        key={key}
        type="button"
        role="menuitem"
        tabIndex={-1}
        onClick={() => {
          close();
          item.onSelect?.();
        }}
        className={row(item)}
      >
        {body(item)}
      </button>
    );
  };

  return (
    <div className={cn("relative", className)}>
      <button
        ref={button}
        id={`${id}-button`}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        aria-label={srLabel}
        disabled={disabled}
        onClick={() => (open ? close() : openWith("first"))}
        onKeyDown={onButtonKey}
        className={buttonClassName ?? buttonClass(variant, size)}
      >
        {renderIcon(icon)}
        {label}
        {chevron ? (
          <ChevronDown
            className={cn("size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
            strokeWidth={1.75}
            aria-hidden
          />
        ) : null}
      </button>
      {open ? (
        <div
          ref={menu}
          id={`${id}-menu`}
          role="menu"
          aria-labelledby={`${id}-button`}
          data-surface="light"
          onKeyDown={onMenuKey}
          // Transparent (still focusable) for the one layout pass before it is placed.
          style={pos ? { top: pos.top, left: pos.left, minWidth: pos.minWidth } : { top: 0, left: 0, opacity: 0 }}
          className={cn(overlay, "fixed z-50 max-w-[calc(100vw-1rem)] print:hidden")}
        >
          {header ? (
            <div role="none" className="mb-1 rounded-t-control border-b border-line-soft bg-dialog-head px-3 pt-2 pb-2.5 text-sm font-semibold">
              {header}
            </div>
          ) : null}
          {items.map((entry, i) =>
            entry === "separator" ? (
              <div key={i} role="separator" className="my-1 h-px bg-line-soft" />
            ) : (
              <Fragment key={i}>{renderItem(entry, i)}</Fragment>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}
