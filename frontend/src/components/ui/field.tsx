"use client";

import { CircleX } from "lucide-react";
import { createContext, useContext, useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { describedBy } from "./aria";
import { helper as helperCls, label as labelCls } from "./styles";

interface FieldState {
  id: string;
  describedBy?: string;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldState | null>(null);

/** The Field around a control, if any (Input, Select, Textarea, Combobox read it). */
export function useField(): FieldState | null {
  return useContext(FieldContext);
}

/**
 * Props a control takes from its Field: the id the label points at, aria-describedby (the error,
 * then the helper), aria-invalid and required. The control's own props win.
 */
export function useFieldControl(props: {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false" | "grammar" | "spelling";
  required?: boolean;
  invalid?: boolean;
}) {
  const field = useField();
  const invalid = props.invalid ?? (props["aria-invalid"] === true || props["aria-invalid"] === "true" || field?.invalid);
  return {
    id: props.id ?? field?.id,
    "aria-describedby": describedBy(field?.describedBy, props["aria-describedby"]),
    "aria-invalid": invalid || undefined,
    required: props.required ?? field?.required,
  };
}

/**
 * A labelled form field: the visible label above, the control (`children`), then the helper text and
 * the error. The control inside picks up its id, aria-describedby, aria-invalid and required from
 * here, so `<Field label="Email" error={err}><Input name="email" /></Field>` is complete.
 *
 * An error says what is wrong and how to fix it ("Kinematics has 12 at this difficulty: lower the
 * count or add a difficulty"). `required` marks the label with an asterisk (the control's own
 * `required` is what assistive tech announces); `optional` adds "(optional)" instead.
 */
export function Field({
  label,
  helper,
  error,
  required = false,
  optional = false,
  id,
  hideLabel = false,
  className,
  children,
}: {
  label: ReactNode;
  helper?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  optional?: boolean;
  /** Id of the control; generated when omitted. */
  id?: string;
  /** Keep the label for assistive tech only (a search box whose purpose the page already shows). */
  hideLabel?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const auto = useId();
  const controlId = id ?? `${auto}-control`;
  const helperId = helper ? `${controlId}-helper` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const state: FieldState = {
    id: controlId,
    describedBy: describedBy(errorId, helperId),
    invalid: Boolean(error),
    required,
  };
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={controlId} className={cn(labelCls, hideLabel && "sr-only")}>
        {label}
        {required ? (
          <span aria-hidden className="ml-0.5 text-danger">
            *
          </span>
        ) : optional ? (
          <span className="font-normal"> (optional)</span>
        ) : null}
      </label>
      <FieldContext value={state}>{children}</FieldContext>
      {helper ? (
        <p id={helperId} className={helperCls}>
          {helper}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="flex items-start gap-1.5 text-xs font-semibold text-danger">
          <CircleX className="mt-px size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0">{error}</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * A group of controls under one legend (a fieldset): checkbox lists, radio groups, a date and time
 * pair. Same helper and error lines as Field.
 */
export function FieldGroup({
  legend,
  helper,
  error,
  hideLegend = false,
  className,
  children,
}: {
  legend: ReactNode;
  helper?: ReactNode;
  error?: ReactNode;
  hideLegend?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const auto = useId();
  const helperId = helper ? `${auto}-helper` : undefined;
  const errorId = error ? `${auto}-error` : undefined;
  return (
    <fieldset
      aria-describedby={describedBy(errorId, helperId)}
      aria-invalid={error ? true : undefined}
      className={cn("flex min-w-0 flex-col gap-1.5", className)}
    >
      <legend className={cn(labelCls, "mb-1.5 p-0", hideLegend && "sr-only")}>{legend}</legend>
      {children}
      {helper ? (
        <p id={helperId} className={helperCls}>
          {helper}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="flex items-start gap-1.5 text-xs font-semibold text-danger">
          <CircleX className="mt-px size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0">{error}</span>
        </p>
      ) : null}
    </fieldset>
  );
}
