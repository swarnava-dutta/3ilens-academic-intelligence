"use client";

import { ChevronDown, CircleAlert } from "lucide-react";
import { createContext, useContext, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { describedBy, focusRing } from "@/components/ui";
import { cn } from "@/lib/utils";

interface FieldState {
  id: string;
  describedBy?: string;
  invalid: boolean;
}

const FieldContext = createContext<FieldState | null>(null);

function useControl() {
  const field = useContext(FieldContext);
  return {
    id: field?.id,
    "aria-describedby": field?.describedBy,
    "aria-invalid": field?.invalid || undefined,
  };
}

/**
 * A field of the sign-in and sign-up forms: the visible label, then the helper text (above the box,
 * so it does not move when an error appears), the control, then the error. The control inside takes
 * the id, aria-describedby (helper and error) and aria-invalid from here.
 */
export function AuthField({
  id,
  label,
  helper,
  error,
  className,
  children,
}: {
  id: string;
  label: ReactNode;
  helper?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const helperId = helper ? `${id}-helper` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const state: FieldState = { id, describedBy: describedBy(helperId, errorId), invalid: Boolean(error) };
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      <label htmlFor={id} className="text-dense font-bold text-ink-800">
        {label}
      </label>
      {helper ? (
        <p id={helperId} className="mt-0.5 text-dense text-fg-muted">
          {helper}
        </p>
      ) : null}
      <div className="mt-1.5">
        <FieldContext value={state}>{children}</FieldContext>
      </div>
      {error ? (
        <p id={errorId} className="auth-rise mt-1.5 flex items-start gap-1.5 text-dense text-danger-hover">
          <CircleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0">{error}</span>
        </p>
      ) : null}
    </div>
  );
}

/** 44 px text input (16 px text on phones, 14 px above), with hover, focus, invalid and disabled states (auth.css). */
export function AuthInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const control = useControl();
  return <input {...rest} {...control} className={cn("auth-control", className)} />;
}

/**
 * Password input with a Show / Hide text button inside the box. Pasting and password managers work;
 * the button names itself ("Show password", "Hide password") and points at the input.
 */
export function AuthPassword({ className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [shown, setShown] = useState(false);
  const control = useControl();
  return (
    <div className="relative">
      <input
        {...rest}
        {...control}
        type={shown ? "text" : "password"}
        className={cn("auth-control auth-control-reveal", className)}
      />
      <button
        type="button"
        onClick={() => setShown((value) => !value)}
        aria-controls={control.id}
        disabled={rest.disabled}
        className={cn(
          "absolute top-0.5 right-0.5 h-10 min-w-16 rounded-[6px] px-3 text-sm font-semibold text-primary transition-colors duration-150 ease-out",
          "hover:bg-primary-soft hover:text-primary-hover disabled:cursor-not-allowed disabled:bg-transparent disabled:text-fg-muted",
          "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus",
        )}
      >
        {shown ? "Hide" : "Show"}
        <span className="sr-only"> password</span>
      </button>
    </div>
  );
}

/** Native select at the input's size, with a chevron. */
export function AuthSelect({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  const control = useControl();
  return (
    <div className={cn("relative min-w-0", className)}>
      <select {...rest} {...control} className="auth-control">
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-fg-muted"
        strokeWidth={1.75}
        aria-hidden
      />
    </div>
  );
}

/** A text-only button on the auth pages (Change, a disclosure), 44 px tall. */
export const textButton = cn(
  "inline-flex min-h-11 items-center rounded-control px-2.5 text-sm font-semibold text-primary transition-colors duration-150 ease-out sm:min-h-9",
  "hover:bg-primary-soft hover:text-primary-hover",
  focusRing,
);
