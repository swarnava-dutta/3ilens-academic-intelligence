import { Activity, AlertTriangle, Check, ClipboardCheck, Database, FileText, Loader2, Mic, ScanLine, ScanText, TrendingUp, XCircle } from "lucide-react";
import { DetailPanel, DetailTag } from "./analytics/shared";
import type { LucideIcon } from "lucide-react";
import type { ProcessingLogEntry, Submission } from "@/lib/types";
import { cn } from "@/lib/utils";

export const PIPELINE_STAGES: { label: string; Icon: LucideIcon }[] = [
  { label: "Ingestion & queue", Icon: FileText },
  { label: "Pre-processing", Icon: ScanLine },
  { label: "OCR & structuring", Icon: ScanText },
  { label: "Rubric evaluation", Icon: ClipboardCheck },
  { label: "Insights & ROI", Icon: TrendingUp },
  { label: "Results stored", Icon: Database },
];

/** Voice answers (FR-2.8): no page pre-processing; "Transcription" then transcript mapping replace OCR. */
export const VOICE_PIPELINE_STAGES: { label: string; Icon: LucideIcon }[] = PIPELINE_STAGES.map((stage, i) =>
  i === 1
    ? { label: "Pre-processing (n/a - audio)", Icon: ScanLine }
    : i === 2
      ? { label: "Transcription & mapping", Icon: Mic }
      : stage,
);

/** processing_log step names written by backend/pipeline.py, main.py (upload) and seed.py. */
const STEP_STAGE: Record<string, number> = {
  ingestion: 0,
  queue: 0,
  queued: 0,
  "pre-processing": 1,
  "ocr & parse": 2,
  "ocr & answer structuring": 2,
  transcription: 2,
  "rubric evaluation": 3,
  "insights & roi": 4,
  persistence: 5,
};

/** Fallback for other wording. Most specific first; generic ingestion words last. */
const MATCHERS: [number, RegExp][] = [
  [1, /pre.?process|deskew|dpi|contrast|prepar|render/i],
  [2, /ocr|vision|extract|transcri|structur|handwrit/i],
  [3, /evaluat|grad|rubric|scor/i],
  [4, /insight|roi|priorit|master/i],
  [5, /persist|sav|stor|complet|finali/i],
  // "queued" (not "queue") so the "Dead-letter queue" log step is not read as ingestion.
  [0, /queued|upload|ingest|receiv|pending|wait/i],
];

/** Stage index for a log step / current_step name; -1 for non-stage steps ("Human review", "Dead-letter queue"). */
function stageOf(step: string | null | undefined): number {
  const name = (step ?? "").trim();
  if (!name) return -1;
  const exact = STEP_STAGE[name.toLowerCase()];
  if (exact !== undefined) return exact;
  for (const [i, re] of MATCHERS) if (re.test(name)) return i;
  return -1;
}

/** The DLQ entry reads "<step> failed - routed to the dead-letter queue ...": the stage that broke. */
function failedStage(text: string | null | undefined): number {
  const m = /^(.+?) failed\b/i.exec((text ?? "").trim());
  return m ? stageOf(m[1]) : -1;
}

export type StageState = "done" | "active" | "review" | "failed" | "not-run" | "waiting";

/**
 * Each stage's state from what actually ran: a stage is done only if it wrote a log entry and the
 * pipeline moved past it. The halting stage is the last one that ran (for failures, the one the DLQ
 * entry names). Returns null when nothing in the record locates the pipeline.
 */
export function stageStates(
  submission: Pick<Submission, "status" | "current_step" | "error_message">,
  log: ProcessingLogEntry[],
): StageState[] | null {
  const { status } = submission;
  const ran = new Set<number>();
  let failedAt = -1;
  for (const entry of log) {
    const i = stageOf(entry.step);
    if (i >= 0) ran.add(i);
    else if (status === "FAILED") failedAt = Math.max(failedAt, failedStage(entry.message));
  }
  if (status === "COMPLETED") return PIPELINE_STAGES.map(() => "done");

  const reached = ran.size > 0 ? Math.max(...ran) : -1;
  let halt: number;
  if (status === "FAILED") {
    halt = failedAt >= 0 ? failedAt : reached >= 0 ? reached : failedStage(submission.error_message);
  } else if (status === "HUMAN_REVIEW_REQUIRED") {
    halt = reached;
  } else {
    halt = Math.max(reached, stageOf(submission.current_step), 0);
  }
  if (halt < 0) return null;

  const haltState: StageState = status === "FAILED" ? "failed" : status === "HUMAN_REVIEW_REQUIRED" ? "review" : "active";
  // No stage entries at all (older records): assume the earlier stages ran.
  const trustLog = ran.size > 0;
  return PIPELINE_STAGES.map((_, i) => {
    if (i === halt) return haltState;
    if (i < halt) return !trustLog || ran.has(i) ? "done" : "not-run";
    return haltState === "active" ? "waiting" : "not-run";
  });
}

const LOOK: Record<StageState, { label: string; look: string; iconLook: string; Icon?: LucideIcon }> = {
  done: { label: "Done", Icon: Check, look: "border-line bg-surface text-fg", iconLook: "text-ok-600" },
  active: {
    label: "In progress",
    Icon: Loader2,
    look: "border-accent-700 bg-surface text-heading",
    iconLook: "text-accent-700",
  },
  review: {
    label: "Paused for review",
    Icon: AlertTriangle,
    look: "border-warn-500/40 bg-warn-50 text-warn-700",
    iconLook: "text-warn-700",
  },
  failed: { label: "Failed here", Icon: XCircle, look: "border-bad-600/30 bg-bad-50 text-bad-600", iconLook: "text-bad-600" },
  "not-run": {
    label: "Not run",
    look: "border-dashed border-line-strong bg-surface text-fg-muted",
    iconLook: "text-fg-muted",
  },
  waiting: { label: "Waiting", look: "border-line bg-surface text-fg-muted", iconLook: "text-fg-muted" },
};

export function PipelineStepper({ states, voice = false }: { states: StageState[]; voice?: boolean }) {
  const stages = voice ? VOICE_PIPELINE_STAGES : PIPELINE_STAGES;
  return (
    <DetailPanel title="Processing Pipeline" icon={Activity} className="[&>div:first-child_h3]:text-base"><ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Pipeline progress">
      {stages.map((stage, i) => {
        const state = states[i] ?? "waiting";
        const { label, look, iconLook, Icon = stage.Icon } = LOOK[state];
        const current = state === "active" || state === "review" || state === "failed";
        return (
          <li
            key={stage.label}
            className={cn("flex items-center gap-2 rounded-control border px-3 py-2 [print-color-adjust:exact]", look)}
            aria-current={current ? "step" : undefined}
          >
            <Icon className={cn("size-4 shrink-0", iconLook, state === "active" && "motion-safe:animate-spin")} aria-hidden />
            <span className="min-w-0">
              <span className="block break-words text-xs font-semibold">{stage.label}</span>
              <DetailTag tone={state === "done" ? "ok" : state === "failed" ? "bad" : state === "review" ? "warn" : state === "active" ? "info" : "neutral"} className="mt-1">{label}</DetailTag>
            </span>
          </li>
        );
      })}
    </ol></DetailPanel>
  );
}
