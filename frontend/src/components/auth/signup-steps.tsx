import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Where the visitor is in the sign-up: one bar per step, filled up to the current step (the fill
 * slides in over 240 ms on a change, never on first paint), with a numbered badge and the step's name
 * under it; a done step shows a tick. The labels stay on one row at every width; the current step has
 * aria-current.
 */
export function SignupSteps({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <ol
      aria-label="Sign-up steps"
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
    >
      {steps.map((label, i) => {
        const state = i < current ? "done" : i === current ? "current" : "upcoming";
        return (
          <li key={label} aria-current={state === "current" ? "step" : undefined} className="min-w-0">
            <span aria-hidden className="auth-step-track block h-1.5 overflow-hidden rounded-tag bg-line">
              <span
                className={cn(
                  "auth-step-fill block h-full origin-left bg-nav-active transition-transform duration-[240ms] ease-out motion-reduce:transition-none",
                  state === "upcoming" ? "scale-x-0" : "scale-x-100",
                )}
              />
            </span>
            <span
              className={cn(
                "mt-2 flex items-center gap-1.5 truncate text-dense/5",
                state === "current" ? "font-bold text-heading" : "text-fg-muted",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums",
                  state === "done" && "bg-ok-50 text-ok-600",
                  state === "current" && "bg-primary-gradient text-white",
                  state === "upcoming" && "bg-line-soft text-fg-muted",
                )}
              >
                {state === "done" ? <Check className="size-3.5" strokeWidth={2.5} /> : i + 1}
              </span>
              <span className="truncate">{label}</span>
              <span className="sr-only">
                {state === "done" ? ", done" : state === "current" ? ", current step" : ", not started"}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
