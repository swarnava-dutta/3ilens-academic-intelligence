// The processing states a student and the report lists show for a sheet or an attempt:
// Received, Validating, Needs input, Scoring, Report ready, Failed. They come from the submission's
// real status and its current pipeline step; the pipeline's own step names (pipeline.py) stay as
// they are and are only read here.
import type { Submission } from "@/lib/types";
import { sheetStage } from "@/components/student/format";

export type ProcessingState = "received" | "validating" | "needs_input" | "scoring" | "ready" | "failed";

export const PROCESSING_LABEL: Record<ProcessingState, string> = {
  received: "Received",
  validating: "Validating",
  needs_input: "Needs your check",
  scoring: "Scoring",
  ready: "Ready to release",
  failed: "Failed",
};

/** The flow in order (Needs input and Failed are side states). */
export const PROCESSING_FLOW: ProcessingState[] = ["received", "validating", "scoring", "ready"];

export function processingState(s: Pick<Submission, "status" | "current_step">): ProcessingState {
  return sheetStage(s);
}

/** Tag tone for a state: waiting on someone is warn, failure is bad, ready is ok. */
export function processingTone(state: ProcessingState): "neutral" | "accent" | "ok" | "warn" | "bad" {
  if (state === "ready") return "ok";
  if (state === "failed") return "bad";
  if (state === "needs_input") return "warn";
  return "accent";
}
