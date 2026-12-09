"use client";

import { ChevronDown, Eye, EyeOff } from "lucide-react";
import { useState, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { useFieldControl } from "./field";
import { field } from "./styles";

/** Native props plus `invalid` (a danger border and aria-invalid; a Field with an error sets it too). */
type ControlProps = { invalid?: boolean };

export type InputProps = InputHTMLAttributes<HTMLInputElement> & ControlProps;

/**
 * Text input: 40 px (44 px and 16 px text below 640 px), white, border-strong edge. Inside a Field it
 * takes the label's id and the helper and error descriptions.
 */
export function Input({ invalid, className, ...rest }: InputProps) {
  const control = useFieldControl({ ...rest, invalid });
  return <input {...rest} {...control} className={cn(field, className)} />;
}

/**
 * Password input with a Show / Hide button inside the box (pasting stays allowed). Give it
 * autoComplete="current-password" on sign-in and "new-password" on sign-up.
 */
export function PasswordInput({ invalid, className, ...rest }: Omit<InputProps, "type">) {
  const [shown, setShown] = useState(false);
  const control = useFieldControl({ ...rest, invalid });
  return (
    <div className={cn("relative min-w-0", className)}>
      <input {...rest} {...control} type={shown ? "text" : "password"} className={cn(field, "pr-12 sm:pr-10")} />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-pressed={shown}
        aria-label={shown ? "Hide password" : "Show password"}
        title={shown ? "Hide password" : "Show password"}
        disabled={rest.disabled}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-control text-fg-muted transition-colors duration-150 ease-out hover:bg-accent-50 hover:text-primary focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus disabled:cursor-not-allowed sm:w-10"
      >
        {shown ? (
          <EyeOff className="size-4" strokeWidth={1.75} aria-hidden />
        ) : (
          <Eye className="size-4" strokeWidth={1.75} aria-hidden />
        )}
      </button>
    </div>
  );
}

/** The same control under the name the sign-in and sign-up screens use. */
export const PasswordField = PasswordInput;

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & ControlProps;

/** Multi-line text input; grows from 4 rows and can be resized vertically. */
export function Textarea({ invalid, className, rows = 4, ...rest }: TextareaProps) {
  const control = useFieldControl({ ...rest, invalid });
  return <textarea {...rest} {...control} rows={rows} className={cn(field, "h-auto resize-y py-2 sm:h-auto", className)} />;
}

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & ControlProps;

/**
 * Native select with the field look and a chevron; pass <option> children. Size it to its options
 * with a width class (`sm:w-60`); it is full width by default.
 */
export function Select({ invalid, className, children, ...rest }: SelectProps) {
  const control = useFieldControl({ ...rest, invalid });
  return (
    <div className={cn("relative min-w-0", className)}>
      <select {...rest} {...control} className={cn(field, "cursor-pointer appearance-none bg-panel-info pr-9")}>
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-fg-muted"
        strokeWidth={1.75}
        aria-hidden
      />
    </div>
  );
}
