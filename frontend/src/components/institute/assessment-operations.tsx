"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { ClipboardList } from "lucide-react";
import Link from "next/link";
import { DataTable, ErrorState, Notice, Panel, Tag, type DataTableColumn, type Tone } from "@/components/ui";
import { focusRing } from "@/components/ui/styles";
import { processingState } from "@/components/report/processing-state";
import { hasAnswersToConfirm, type QueueFilter } from "@/components/workspace/format";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";

type OperationState = "received" | "validating" | "needs_input" | "needs_review" | "scoring" | "ready" | "released" | "failed";

interface OperationRow {
  state: OperationState;
  label: string;
  tone: Tone;
  filter: QueueFilter;
  hash: string;
  count: number;
}

const STATES: Omit<OperationRow, "count">[] = [
  { state: "received", label: "Received", tone: "neutral", filter: "PROCESSING", hash: "#queue-processing" },
  { state: "validating", label: "Validating", tone: "info", filter: "PROCESSING", hash: "#queue-processing" },
  { state: "needs_input", label: "Needs input", tone: "warn", filter: "HUMAN_REVIEW_REQUIRED", hash: "#queue-review" },
  { state: "needs_review", label: "Needs review", tone: "warn", filter: "HUMAN_REVIEW_REQUIRED", hash: "#queue-review" },
  { state: "scoring", label: "Scoring", tone: "info", filter: "PROCESSING", hash: "#queue-processing" },
  { state: "ready", label: "Ready", tone: "ok", filter: "COMPLETED", hash: "#queue-completed" },
  { state: "released", label: "Released", tone: "ok", filter: "COMPLETED", hash: "#queue-completed" },
  { state: "failed", label: "Failed", tone: "bad", filter: "FAILED", hash: "#queue-failed" },
];

const INPUT_REASONS = new Set<Submission["review_reason"]>(["paper_mismatch", "paper_reordered", "no_answers"]);

function stateOf(submission: Submission): OperationState {
  if (submission.status === "HUMAN_REVIEW_REQUIRED") {
    return INPUT_REASONS.has(submission.review_reason) ? "needs_input" : "needs_review";
  }
  if (hasAnswersToConfirm(submission)) return "needs_review";
  if (submission.status === "COMPLETED" && submission.release_status === "RELEASED") return "released";
  return processingState(submission);
}

const COLUMNS: DataTableColumn<OperationRow>[] = [
  { key: "status", header: "Status", cell: (row) => <Tag tone={row.tone}>{row.label}</Tag> },
  { key: "count", header: "Count", align: "right", cell: (row) => <span className="font-bold text-heading">{row.count}</span> },
];

/** Every received sheet belongs to one workflow state, including reports held for confirmation. */
export function AssessmentOperations({
  submissions,
  error,
  onRetry,
}: {
  submissions: Submission[] | null;
  error: string | null;
  onRetry: () => void;
}) {
  const staff = useStaffRoutes();
  const counts = new Map<OperationState, number>();
  for (const submission of submissions ?? []) {
    const state = stateOf(submission);
    counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  const rows = STATES.map((state) => ({ ...state, count: counts.get(state.state) ?? 0 }));

  return (
    <Panel id="assessment-operations" title="Assessment operations" icon={ClipboardList} className="scroll-mt-4">
      {submissions && error ? <Notice tone="warn" className="mb-2">Showing the last loaded counts.</Notice> : null}
      {submissions ? <ul className="grid grid-cols-2 gap-2 min-[701px]:hidden" aria-label="Assessment workflow states">
        {rows.map((row) => <li key={row.state} className="min-w-0">
          <Link
            href={`${staff.intake({ status: row.filter })}${row.hash}`}
            aria-label={`${row.label}: ${row.count} sheets. Open intake queue.`}
            className={cn("flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-control border border-line-soft px-2 py-2 hover:bg-sunken", focusRing)}
          >
            <Tag tone={row.count > 0 ? row.tone : "neutral"}>{row.label}</Tag>
            <span className={cn("shrink-0 whitespace-nowrap text-sm font-bold tabular-nums", row.count > 0 ? "text-heading" : "text-fg-muted")}>{row.count}</span>
          </Link>
        </li>)}
      </ul> : null}
      <DataTable
        columns={COLUMNS}
        rows={submissions ? rows : []}
        rowKey={(row) => row.state}
        rowHref={(row) => `${staff.intake({ status: row.filter })}${row.hash}`}
        caption="Answer sheets by assessment workflow state. Select a state to open its intake queue group."
        loading={!submissions && !error}
        loadingRows={4}
        error={!submissions && error ? <ErrorState what="Could not load assessment operations." detail={error} onRetry={onRetry} /> : undefined}
        dense
        stack="never"
        className={submissions ? "hidden min-[701px]:block" : undefined}
      />
    </Panel>
  );
}
