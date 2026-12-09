"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { describedBy } from "./aria";
import { focusRing, helper as helperCls, label as labelCls } from "./styles";

/** The native box, in the primary colour (accent-color), 16 px, with the focus ring. */
const box = "mt-0.5 size-4 shrink-0 cursor-pointer rounded border border-line-strong bg-surface accent-primary disabled:cursor-not-allowed " + focusRing;

/**
 * A checkbox with its label to the right and an optional description under it. The whole row is the
 * label, 44 px tall below 640 px.
 */
export function Checkbox({
  label,
  description,
  className,
  id,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode; description?: ReactNode }) {
  const auto = useId();
  const inputId = id ?? auto;
  const descId = description ? `${inputId}-desc` : undefined;
  return (
    <label
      htmlFor={inputId}
      className={cn(
        "flex min-h-11 cursor-pointer items-start gap-2.5 py-2.5 text-sm text-fg sm:min-h-0 sm:py-1",
        rest.disabled && "cursor-not-allowed text-fg-muted",
        className,
      )}
    >
      <input
        {...rest}
        id={inputId}
        type="checkbox"
        aria-describedby={describedBy(descId, rest["aria-describedby"])}
        className={box}
      />
      <span className="min-w-0">
        <span className="block font-semibold">{label}</span>
        {description ? (
          <span id={descId} className="mt-0.5 block text-dense text-fg-muted">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export interface RadioOption<T extends string = string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  /** Right-aligned detail in a card ("180 questions, 3 h 20 min"). */
  meta?: ReactNode;
  disabled?: boolean;
}

/**
 * Native radio buttons in a fieldset. `variant="list"` (default) is a plain list; `variant="card"`
 * makes each option a full-width bordered row, the selected one in primary-soft with a primary
 * border (the test player's answer options, the builder's pattern choice). Arrow keys move the
 * choice, as with any native radio group. Rows are 44 px tall at least.
 */
export function RadioGroup<T extends string>({
  label,
  hideLabel = false,
  name,
  options,
  value,
  onChange,
  variant = "list",
  disabled = false,
  helper,
  error,
  columns = 1,
  className,
}: {
  /** The legend. */
  label: ReactNode;
  hideLabel?: boolean;
  /** The radio group's name; generated when omitted. */
  name?: string;
  options: readonly RadioOption<T>[];
  /** null: nothing chosen yet. */
  value: T | null;
  onChange: (value: T) => void;
  variant?: "list" | "card";
  /** Freezes every option (while an answer is being saved or submitted). */
  disabled?: boolean;
  helper?: ReactNode;
  error?: ReactNode;
  /** Cards side by side from 640 px. */
  columns?: 1 | 2 | 3;
  className?: string;
}) {
  const auto = useId();
  const groupName = name ?? auto;
  const helperId = helper ? `${auto}-helper` : undefined;
  const errorId = error ? `${auto}-error` : undefined;
  const card = variant === "card";
  return (
    <fieldset
      disabled={disabled}
      aria-describedby={describedBy(errorId, helperId)}
      className={cn("min-w-0", className)}
    >
      <legend className={cn(labelCls, "mb-1.5 p-0", hideLabel && "sr-only")}>{label}</legend>
      <div
        className={cn(
          card ? "grid gap-2" : "flex flex-col",
          card && columns === 2 && "sm:grid-cols-2",
          card && columns === 3 && "sm:grid-cols-3",
        )}
      >
        {options.map((o) => {
          const id = `${auto}-${o.value}`;
          const descId = o.description ? `${id}-desc` : undefined;
          const checked = value === o.value;
          const off = disabled || o.disabled;
          return (
            <label
              key={o.value}
              htmlFor={id}
              className={cn(
                "flex min-h-11 cursor-pointer items-start gap-2.5 text-sm text-fg",
                card
                  ? cn(
                      "rounded-control border px-3 py-2.5 transition-colors duration-150 ease-out",
                      checked
                        ? "border-primary bg-primary-soft"
                        : "border-line-strong bg-panel hover:bg-accent-50",
                      "has-[input:focus-visible]:outline-3 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus",
                    )
                  : "py-2.5 sm:min-h-0 sm:py-1",
                off && "cursor-not-allowed opacity-60 hover:bg-surface",
              )}
            >
              <input
                id={id}
                type="radio"
                name={groupName}
                value={o.value}
                checked={checked}
                disabled={o.disabled}
                aria-describedby={descId}
                onChange={() => onChange(o.value)}
                className={cn(box, "rounded-full", card && "focus-visible:outline-none")}
              />
              <span className="min-w-0 flex-1">
                <span className={cn("block font-semibold", checked && card && "text-heading")}>{o.label}</span>
                {o.description ? (
                  <span id={descId} className="mt-0.5 block text-dense text-fg-muted">
                    {o.description}
                  </span>
                ) : null}
              </span>
              {o.meta ? <span className="shrink-0 text-dense text-fg-muted">{o.meta}</span> : null}
            </label>
          );
        })}
      </div>
      {helper ? (
        <p id={helperId} className={cn(helperCls, "mt-1")}>
          {helper}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="mt-1 text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
