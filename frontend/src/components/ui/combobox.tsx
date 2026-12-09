"use client";

import { Check, ChevronDown, X } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useFieldControl } from "./field";
import { field, overlay } from "./styles";

export interface ComboboxOption {
  value: string;
  label: string;
  /** Right-aligned detail ("42 questions"). */
  meta?: ReactNode;
  disabled?: boolean;
}

type Single = { multiple?: false; value: string | null; onChange: (value: string | null) => void };
type Multiple = { multiple: true; value: string[]; onChange: (value: string[]) => void };

export type ComboboxProps = (Single | Multiple) & {
  options: readonly ComboboxOption[];
  placeholder?: string;
  /** Said when nothing matches the typed text ("No chapter matches"). */
  emptyText?: string;
  /** What one result is called, for the screen-reader count ("chapter" gives "12 chapters"). */
  noun?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  className?: string;
};

const norm = (s: string) => s.toLocaleLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

/**
 * A text box that filters a list (the ARIA combobox pattern with a listbox popup). Type to filter;
 * Down and Up move through the matches, Enter picks one, Esc closes the list. With `multiple`, the
 * list stays open after each pick, the picks show as removable chips under the box, and Backspace in
 * an empty box removes the last one. Put it inside a Field for its label.
 */
export function Combobox(props: ComboboxProps) {
  const { options, placeholder, emptyText = "Nothing matches", noun = "result", disabled, invalid, className } = props;
  const control = useFieldControl({ id: props.id, "aria-describedby": props["aria-describedby"], invalid });
  const auto = useId();
  const listId = `${auto}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  const selected = useMemo(
    () => new Set(props.multiple ? props.value : props.value !== null ? [props.value] : []),
    [props.multiple, props.value],
  );
  const selectedLabel = !props.multiple && props.value !== null ? options.find((o) => o.value === props.value)?.label ?? "" : "";
  const text = query ?? (props.multiple ? "" : selectedLabel);
  const matches = useMemo(() => {
    const q = query ? norm(query.trim()) : "";
    return q ? options.filter((o) => norm(o.label).includes(q)) : options;
  }, [options, query]);
  const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));
  const activeOption = open ? matches[activeIndex] : undefined;

  const scrollTo = (i: number) => {
    window.requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-index="${i}"]`)?.scrollIntoView({ block: "nearest" });
    });
  };
  const move = (i: number) => {
    setActive(i);
    scrollTo(i);
  };

  const pick = (o: ComboboxOption) => {
    if (o.disabled) return;
    if (props.multiple) {
      const next = selected.has(o.value) ? props.value.filter((v) => v !== o.value) : [...props.value, o.value];
      props.onChange(next);
      setQuery(null);
    } else {
      props.onChange(o.value);
      setQuery(null);
      setOpen(false);
    }
  };

  const remove = (value: string) => {
    if (props.multiple) props.onChange(props.value.filter((v) => v !== value));
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!open) {
          setOpen(true);
          move(0);
        } else move(Math.min(activeIndex + 1, matches.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        if (!open) {
          setOpen(true);
          move(matches.length - 1);
        } else move(Math.max(activeIndex - 1, 0));
        break;
      case "Enter":
        if (open && activeOption) {
          e.preventDefault();
          pick(activeOption);
        }
        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          e.stopPropagation(); // inside a dialog, Esc closes the list first
          setOpen(false);
        } else if (query) {
          e.preventDefault();
          setQuery(null);
        }
        break;
      case "Backspace":
        if (props.multiple && !text && props.value.length) props.onChange(props.value.slice(0, -1));
        break;
    }
  };

  const count = matches.length;
  const status = open ? (count ? `${count} ${noun}${count === 1 ? "" : "s"}` : emptyText) : "";
  const chips = props.multiple ? props.value.map((v) => options.find((o) => o.value === v) ?? { value: v, label: v }) : [];

  return (
    <div className={cn("relative min-w-0", className)}>
      <div className="relative">
        <input
          ref={inputRef}
          {...control}
          type="text"
          role="combobox"
          aria-label={props["aria-label"]}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeOption ? `${auto}-opt-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setOpen(false);
            setQuery(null);
          }}
          className={cn(field, "pr-9")}
        />
        <ChevronDown
          className={cn(
            "pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-fg-muted transition-transform duration-150 motion-reduce:transition-none",
            open && "rotate-180",
          )}
          strokeWidth={1.75}
          aria-hidden
        />
        {open ? (
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-multiselectable={props.multiple || undefined}
            data-surface="light"
            className={cn(overlay, "absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto")}
            // Keeps focus in the box while an option is clicked.
            onMouseDown={(e) => e.preventDefault()}
          >
            {matches.length === 0 ? (
              <li role="presentation" className="px-3 py-2 text-sm text-fg-muted">
                {emptyText}
              </li>
            ) : (
              matches.map((o, i) => {
                const on = selected.has(o.value);
                return (
                  <li
                    key={o.value}
                    id={`${auto}-opt-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={on}
                    aria-disabled={o.disabled || undefined}
                    onClick={() => pick(o)}
                    onMouseMove={() => activeIndex !== i && setActive(i)}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-sm text-fg sm:min-h-9",
                      (i === activeIndex || on) && "bg-accent-50 text-accent-800",
                      o.disabled && "cursor-not-allowed text-fg-muted",
                    )}
                  >
                    <Check className={cn("size-4 shrink-0 text-primary", !on && "invisible")} strokeWidth={1.75} aria-hidden />
                    <span className="min-w-0 flex-1">{o.label}</span>
                    {o.meta ? <span className="shrink-0 text-dense text-fg-muted">{o.meta}</span> : null}
                  </li>
                );
              })
            )}
          </ul>
        ) : null}
      </div>
      <span role="status" className="sr-only">
        {status}
      </span>
      {chips.length ? (
        <ul aria-label="Chosen" className="mt-2 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <li key={c.value}>
              <button
                type="button"
                onClick={() => remove(c.value)}
                disabled={disabled}
                aria-label={`Remove ${c.label}`}
                className="inline-flex min-h-11 items-center gap-1 rounded-tag bg-accent-50 py-1 pr-2 pl-2 text-xs font-semibold text-accent-800 transition-colors duration-150 ease-out hover:bg-primary hover:text-primary-foreground sm:min-h-9 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {c.label}
                <X className="size-3.5" strokeWidth={1.75} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
