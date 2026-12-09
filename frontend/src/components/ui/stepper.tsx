import { Circle, CircleCheck, CircleDot, CircleX } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StepState = "upcoming" | "current" | "done" | "error";

export interface Step {
  id: string;
  label: ReactNode;
  state: StepState;
  /** One short line under the label ("180 questions, +4/−1"). */
  description?: ReactNode;
}

const STATE: Record<StepState, { Icon: typeof Circle; icon: string; label: string; sr: string }> = {
  done: { Icon: CircleCheck, icon: "text-ok-600", label: "font-semibold text-fg", sr: "done" },
  current: { Icon: CircleDot, icon: "text-primary", label: "font-bold text-heading", sr: "current step" },
  error: { Icon: CircleX, icon: "text-danger", label: "font-semibold text-danger", sr: "needs attention" },
  upcoming: { Icon: Circle, icon: "text-border-strong", label: "text-fg-muted", sr: "not started" },
};

/**
 * Progress through a short flow (sign-up, Intake's "Answer key, Answer sheets, Grading", the test
 * builder). Each step names its real stage and shows its state with an icon as well as colour; the
 * current one carries aria-current="step". No step numbers. Horizontal steps stack from top to
 * bottom below 640 px. Follow the real state: never mark a step done that has not happened.
 */
export function Stepper({
  steps,
  orientation = "horizontal",
  label = "Progress",
  className,
}: {
  steps: readonly Step[];
  orientation?: "horizontal" | "vertical";
  /** Accessible name of the list. */
  label?: string;
  className?: string;
}) {
  const horizontal = orientation === "horizontal";
  return (
    <ol
      aria-label={label}
      className={cn("flex min-w-0 flex-col rounded-panel border border-panel-border bg-panel p-3 shadow-panel", horizontal ? "gap-2 sm:flex-row sm:items-start sm:gap-0" : "gap-0", className)}
    >
      {steps.map((step, i) => {
        const s = STATE[step.state];
        const last = i === steps.length - 1;
        return (
          <li
            key={step.id}
            aria-current={step.state === "current" ? "step" : undefined}
            className={cn(
              "relative flex min-w-0 gap-2.5 rounded-control",
              horizontal ? (last ? "sm:flex-none" : "sm:flex-1") : "pb-4 last:pb-0",
            )}
          >
            <s.Icon className={cn("mt-0.5 size-5 shrink-0 rounded-full", step.state === "done" && "bg-ok-50", step.state === "current" && "bg-accent-50", step.state === "error" && "bg-bad-50", s.icon)} strokeWidth={1.75} aria-hidden />
            {/* Vertical: a line down from this icon to the next one. */}
            {!horizontal && !last ? (
              <span aria-hidden className={cn("absolute top-6 bottom-0 left-[9.5px] w-px", step.state === "done" ? "bg-ok-500" : "bg-line")} />
            ) : null}
            <span className="min-w-0">
              <span className={cn("block text-sm", s.label)}>
                {step.label}
                <span className="sr-only">, {s.sr}</span>
              </span>
              {step.description ? <span className="mt-0.5 block text-dense text-fg-muted">{step.description}</span> : null}
            </span>
            {/* Horizontal, from 640 px: a line across to the next step. */}
            {horizontal && !last ? (
              <span
                aria-hidden
                className={cn("mx-3 mt-3 hidden h-px min-w-6 flex-1 sm:block", step.state === "done" ? "bg-ok-500" : "bg-line")}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
