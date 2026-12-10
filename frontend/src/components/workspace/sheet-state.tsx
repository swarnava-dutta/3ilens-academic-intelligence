import { CircleCheck, CircleX, Clock, LoaderCircle, TriangleAlert } from "lucide-react";
import { tag, type Tone } from "@/components/ui/styles";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SHEET_STATE_LABEL, sheetStage, type SheetState } from "./format";

const STYLE: Record<SheetState, { tone: Tone; Icon: typeof Clock; spin?: boolean }> = {
  received: { tone: "info", Icon: Clock },
  validating: { tone: "info", Icon: LoaderCircle, spin: true },
  scoring: { tone: "info", Icon: LoaderCircle, spin: true },
  needs_input: { tone: "warn", Icon: TriangleAlert },
  report_ready: { tone: "ok", Icon: CircleCheck },
  failed: { tone: "bad", Icon: CircleX },
};

/**
 * A sheet's processing state as a tag (Received, Validating, Needs input, Scoring, Report ready,
 * Failed): the state colour plus an icon, so it never relies on colour alone.
 */
export function SheetStateTag({ submission, className }: { submission: Pick<Submission, "status" | "current_step" | "release_status" | "low_confidence_answers">; className?: string }) {
  const { state } = sheetStage(submission);
  const s = STYLE[state];
  const { Icon } = s;
  return (
    <span className={cn(tag(s.tone), className)}>
      <Icon className={cn("size-3.5 shrink-0", s.spin && "motion-safe:animate-spin")} strokeWidth={1.75} aria-hidden />
      {submission.status === "COMPLETED" ? submission.release_status === "RELEASED" ? "Released"
        : (submission.low_confidence_answers ?? 0) > 0 ? "Needs your check" : "Ready to release" : SHEET_STATE_LABEL[state]}
    </span>
  );
}
